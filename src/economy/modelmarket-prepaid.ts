import { closeSync, fsyncSync, linkSync, mkdirSync, openSync, readdirSync, unlinkSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import { type Address, type Hex, type PrivateKeyAccount } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { z } from "zod";
import { readPrivateCheckoutFile, writeCheckoutRecord } from "../checkout/itch-purchase.js";
import { fetchNoRedirect } from "../credential-fetch.js";
import { verifyEd25519 } from "../verify/index.js";
import { canonicalize } from "./aimarket-mandate.js";

export interface PrepaidConfig {
  apiKeyFile: string;
  hubPublicKey: string;
  depositWallet: string;
  maxCallUsd: string;
  topupUsd: string;
  maxGasFeeUsdc: string;
  dailyTopupUsd: string;
}

export const MODEL_MARKET = "https://modelmarket.dev";
const API = "/ai-market/v2";
const USDC = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const PROTOCOL = "base-usdc-sponsored-topup/1";
const DAY_MS = 86_400_000;
const PAGE_BYTES = 2 * 1024 * 1024;

const address = z.string().regex(/^0x[0-9a-f]{40}$/i).transform((value) => value.toLowerCase() as Address);
const hash = z.string().regex(/^0x[0-9a-f]{64}$/);
const hexSignature = z.string().regex(/^0x[0-9a-f]{130}$/) as z.ZodType<Hex>;
const decimal = z.string().regex(/^\d{1,6}(?:\.\d{1,6})?$/);
const units = z.string().regex(/^\d{1,12}$/);
const accountId = z.string().regex(/^acct_[0-9a-f]+$/);
const safeInt = z.number().int().nonnegative();
const signature = z.object({ algorithm: z.literal("ed25519"), public_key: z.string(), value: z.string() });
const quoteShape = z.object({
  protocol: z.literal(PROTOCOL), account_id: accountId, nonce: hash, net_min_usdc: decimal,
  max_fee_usdc: decimal, gross_usdc: decimal, gas_payer: address, redeem_path: z.string(),
  authorization: z.object({
    primaryType: z.literal("TransferWithAuthorization"),
    types: z.record(z.string(), z.array(z.object({ name: z.string(), type: z.string() }))),
    domain: z.object({ name: z.literal("USD Coin"), version: z.literal("2"), chainId: z.literal(8453),
      verifyingContract: address }),
    message: z.object({ from: address, to: address, value: units, validAfter: z.literal("0"),
      validBefore: units, nonce: hash }),
  }),
});
const fundingShape = z.object({
  accountId, quoteNonce: hash, gasPayer: address, grossUnits: safeInt, maxFeeUnits: safeInt, expires: safeInt,
  walletSignature: hexSignature, startedAtMs: safeInt,
});
const receiptShape = z.object({
  protocol: z.literal(PROTOCOL), account_id: accountId, nonce: hash, tx_hash: hash, payer: address,
  pay_to: address, chain_id: z.literal(8453), asset: address, gross_units: units, credited_mc: safeInt,
  max_fee_mc: safeInt, receipt_id: z.string(),
  sponsor: z.object({ gas_payer: address, fee_mc: safeInt }),
});
const completedShape = z.object({ recordedAtMs: safeInt, receipt: z.record(z.string(), z.unknown()) });

type Funding = z.infer<typeof fundingShape>;

const transferTypes = {
  TransferWithAuthorization: [
    { name: "from", type: "address" }, { name: "to", type: "address" }, { name: "value", type: "uint256" },
    { name: "validAfter", type: "uint256" }, { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" },
  ],
} as const;
const domainTypes = [
  { name: "name", type: "string" }, { name: "version", type: "string" }, { name: "chainId", type: "uint256" },
  { name: "verifyingContract", type: "address" },
];

function microUsdc(value: string): number {
  const [whole, fraction = ""] = decimal.parse(value).split(".");
  return Number(whole) * 1_000_000 + Number(fraction.padEnd(6, "0"));
}

function responseMicroUsdc(value: unknown): number | undefined {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return undefined;
  const amount = Math.round(value * 1_000_000);
  return Number.isSafeInteger(amount) && Math.abs(amount / 1_000_000 - value) < 1e-10 ? amount : undefined;
}

function readRecord<T>(path: string, schema: z.ZodType<T>): T | undefined {
  try {
    return schema.parse(JSON.parse(readPrivateCheckoutFile(path, PAGE_BYTES)));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw new Error("ModelMarket funding journal requires reconciliation");
  }
}

async function bodyJson(response: Response): Promise<Record<string, unknown>> {
  if (!response.headers.get("content-type")?.includes("application/json") || !response.body) return {};
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let size = 0;
  let json = "";
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > PAGE_BYTES) throw new Error("ModelMarket response is too large");
      json += decoder.decode(value, { stream: true });
    }
    return z.record(z.string(), z.unknown()).parse(JSON.parse(json + decoder.decode()));
  } finally {
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

export class ModelMarketPrepaid {
  readonly maxCallUsd: number;
  private readonly topupUnits: number;
  private readonly maxFeeUnits: number;
  private readonly dailyUnits: number;
  private readonly depositWallet: Address;
  private readonly apiKey: string;
  private readonly wallet?: PrivateKeyAccount;
  private readonly journal: string;
  private funding?: Promise<void>;

  constructor(private readonly policy: PrepaidConfig, stateDir: string, walletKey?: string) {
    this.maxCallUsd = microUsdc(policy.maxCallUsd) / 1_000_000;
    this.topupUnits = microUsdc(policy.topupUsd);
    this.maxFeeUnits = microUsdc(policy.maxGasFeeUsdc);
    this.dailyUnits = microUsdc(policy.dailyTopupUsd);
    this.depositWallet = address.parse(policy.depositWallet);
    if (!/^[A-Za-z0-9+/]{43}=$/.test(policy.hubPublicKey) || this.maxCallUsd <= 0 ||
        this.topupUnits < 10_000 || this.topupUnits > 100_000_000 || this.topupUnits % 10_000 ||
        this.maxFeeUnits < 10 || this.maxFeeUnits > 1_000 || this.maxFeeUnits % 10 ||
        (this.dailyUnits > 0 && this.dailyUnits < this.topupUnits + this.maxFeeUnits)) {
      throw new Error("Invalid ModelMarket prepaid policy");
    }
    this.apiKey = readPrivateCheckoutFile(policy.apiKeyFile, 1024).trim();
    if (!/^aimk_[A-Za-z0-9_-]+$/.test(this.apiKey)) throw new Error("Invalid ModelMarket prepaid key");
    if (walletKey) this.wallet = privateKeyToAccount(`0x${walletKey.replace(/^0x/i, "")}`);
    this.journal = join(stateDir, `modelmarket-funding-${this.wallet?.address.toLowerCase() ?? "disabled"}`);
  }

  private async request(path: string, body?: object, timeoutMs = 20_000, requestId?: string): Promise<{
    status: number; body: Record<string, unknown>;
  }> {
    const response = await fetchNoRedirect(MODEL_MARKET + API + path, {
      method: body === undefined ? "GET" : "POST",
      headers: { "X-API-Key": this.apiKey, "Content-Type": "application/json",
        ...(requestId ? { "Idempotency-Key": requestId } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
    return { status: response.status, body: await bodyJson(response) };
  }

  async invoke(body: Record<string, unknown>) {
    const rootCeiling = responseMicroUsdc(body.max_price_usd);
    const allowanceCeiling = body.subcontract === undefined ? 0
      : responseMicroUsdc(z.object({ allowance_usd: z.number() }).parse(body.subcontract).allowance_usd);
    if (rootCeiling === undefined || allowanceCeiling === undefined ||
        rootCeiling + allowanceCeiling > Math.round(this.maxCallUsd * 1_000_000)) {
      throw new Error("ModelMarket purchase exceeds the prepaid call limit");
    }
    const ceiling = rootCeiling + allowanceCeiling;
    const requestId = randomUUID();
    const result = await this.request("/invoke", body, 60_000, requestId);
    const needed = responseMicroUsdc(result.body.needed);
    const balance = responseMicroUsdc(result.body.balance);
    // Only the hub's authenticated, pre-execution insufficient-credit reply can
    // cause a refill and a single retry. A timeout may already have charged.
    if (result.status !== 402 || result.body.error !== "payment_required" || needed === undefined ||
        balance === undefined || needed <= balance || needed > ceiling ||
        !this.wallet || this.dailyUnits === 0) return result;
    // The failed hold may be for either part. A retry must be able to reserve both.
    await this.ensureFunds(allowanceCeiling > 0 ? ceiling : needed, result.body.credit_backing === "base_usdc");
    // The hub retains the original 402 for the original idempotency key.
    return this.request("/invoke", body, 60_000, requestId + ":funded");
  }

  private ensureFunds(needed: number, baseOnly: boolean): Promise<void> {
    this.funding ??= this.fund(needed, baseOnly).finally(() => { this.funding = undefined; });
    return this.funding;
  }

  private async account(baseOnly: boolean): Promise<{ id: string; balanceUnits: number }> {
    const response = await this.request("/account");
    const balanceUnits = responseMicroUsdc(baseOnly ? response.body.base_available_usd : response.body.balance_usd);
    if (response.status !== 200 || balanceUnits === undefined || response.body.status !== "active")
      throw new Error("ModelMarket prepaid account unavailable");
    return { id: accountId.parse(response.body.account_id), balanceUnits };
  }

  private verified<T>(wire: unknown, schema: z.ZodType<T>): T {
    const doc = z.record(z.string(), z.unknown()).parse(wire);
    const { signature: signed, ...payload } = doc;
    const sig = signature.parse(signed);
    if (sig.public_key !== this.policy.hubPublicKey || !verifyEd25519(canonicalize(payload), sig.value, sig.public_key)) {
      throw new Error("Untrusted ModelMarket funding document");
    }
    return schema.parse(payload);
  }

  private async prepare(id: string): Promise<Funding> {
    const wallet = this.wallet!;
    const response = await this.request("/account/topup/sponsored", {
      amount_usd: this.policy.topupUsd, max_fee_usdc: this.policy.maxGasFeeUsdc, payer: wallet.address,
    });
    if (response.status !== 200) throw new Error(`ModelMarket top-up quote HTTP ${response.status}`);
    const quote = this.verified(response.body, quoteShape);
    const { domain, types, message } = quote.authorization;
    const now = Date.now();
    const expires = Number(message.validBefore);
    const grossUnits = this.topupUnits + this.maxFeeUnits;
    if (quote.account_id !== id || quote.redeem_path !== `${API}/topups/${quote.nonce}/sponsored` ||
        microUsdc(quote.net_min_usdc) !== this.topupUnits || microUsdc(quote.max_fee_usdc) !== this.maxFeeUnits ||
        microUsdc(quote.gross_usdc) !== grossUnits || Number(message.value) !== grossUnits ||
        message.from !== wallet.address.toLowerCase() || message.to !== this.depositWallet ||
        message.nonce !== quote.nonce || domain.verifyingContract !== USDC ||
        canonicalize(types) !== canonicalize({ EIP712Domain: domainTypes, ...transferTypes }) ||
        expires * 1000 <= now + 60_000 || expires * 1000 > now + 3_600_000) {
      throw new Error("ModelMarket quote differs from the funding policy");
    }
    const walletSignature = await wallet.signTypedData({
      domain, types: transferTypes, primaryType: "TransferWithAuthorization",
      message: { ...message, value: BigInt(message.value), validAfter: 0n, validBefore: BigInt(expires),
        nonce: message.nonce as Hex },
    });
    return { accountId: id, quoteNonce: quote.nonce, gasPayer: quote.gas_payer, grossUnits,
      maxFeeUnits: this.maxFeeUnits, expires, walletSignature, startedAtMs: now };
  }

  private verifyReceipt(record: Funding, wire: unknown): void {
    const receipt = this.verified(wire, receiptShape);
    if (receipt.account_id !== record.accountId || receipt.nonce !== record.quoteNonce ||
        receipt.payer !== this.wallet!.address.toLowerCase() || receipt.pay_to !== this.depositWallet ||
        receipt.asset !== USDC || receipt.sponsor.gas_payer !== record.gasPayer ||
        Number(receipt.gross_units) !== record.grossUnits || receipt.max_fee_mc * 10 !== record.maxFeeUnits ||
        receipt.sponsor.fee_mc > receipt.max_fee_mc ||
        (receipt.credited_mc + receipt.sponsor.fee_mc) * 10 !== record.grossUnits) {
      throw new Error("ModelMarket funding receipt differs from the saved authorization");
    }
  }

  private async redeem(path: string, record: Funding, maySubmit: boolean): Promise<void> {
    // A worker can see another process's link before that process syncs it.
    // Either worker must make it durable before using the signature over HTTP.
    const dir = openSync(this.journal, "r");
    try { fsyncSync(dir); } finally { closeSync(dir); }
    const redeem = `/topups/${record.quoteNonce}/sponsored`;
    for (let attempt = 0; attempt < 8; attempt++) {
      const submit = maySubmit && attempt === 0 && Date.now() < record.expires * 1000;
      const result = await this.request(redeem, submit ? { authorization_signature: record.walletSignature } : {});
      if (result.status === 200) {
        this.verifyReceipt(record, result.body.receipt);
        const receipt = result.body.receipt as Record<string, unknown>;
        writeCheckoutRecord(path + ".receipt", { receipt, recordedAtMs: Date.now() }, false);
        return;
      }
      if (!maySubmit) throw new Error("ModelMarket daily top-up limit reached; saved transfer retained");
      if (![409, 429, 502, 503, 504].includes(result.status) && !(result.status === 400 && !submit)) break;
      if (attempt < 7) await new Promise((resolve) => setTimeout(resolve, 2_000));
    }
    throw new Error(`ModelMarket top-up pending (${record.quoteNonce}); retry the same authorization`);
  }

  private async fund(needed: number, baseOnly: boolean): Promise<void> {
    const acct = await this.account(baseOnly);
    if (acct.balanceUnits >= needed) return;
    mkdirSync(this.journal, { recursive: true, mode: 0o700 });
    const files = readdirSync(this.journal).filter((file) => /^\d{12}\.funding$/.test(file)).sort();
    let reserved = 0;
    for (const [index, file] of files.entries()) {
      if (Number(file.slice(0, 12)) !== index + 1) throw new Error("ModelMarket funding journal gap");
      const path = join(this.journal, file);
      const record = readRecord(path, fundingShape);
      if (!record) throw new Error("ModelMarket funding record missing");
      const completed = readRecord(path + ".receipt", completedShape);
      if (!completed) {
        if (index !== files.length - 1 || record.accountId !== acct.id) {
          throw new Error("ModelMarket funding journal has an unresolved transfer");
        }
        // Recheck the current approval before sending bytes for a quote that
        // might have been saved and never submitted by the previous process.
        await this.redeem(path, record, reserved + record.grossUnits <= this.dailyUnits);
        return;
      }
      this.verifyReceipt(record, completed.receipt);
      // Completion is conservatively used as the end of the rolling window.
      if (Date.now() - completed.recordedAtMs < DAY_MS) reserved += record.grossUnits;
    }
    if (reserved + this.topupUnits + this.maxFeeUnits > this.dailyUnits)
      throw new Error("ModelMarket daily top-up limit reached");
    if ((await this.account(baseOnly)).balanceUnits >= needed) return;
    const next = join(this.journal, `${String(files.length + 1).padStart(12, "0")}.funding`);
    const prepared = await this.prepare(acct.id);
    // Publish a fully fsynced journal row exactly once across all processes.
    // A racing process either sees these same bytes or leaves its own quote unpaid.
    const temp = next + "." + randomUUID();
    writeCheckoutRecord(temp, prepared, true);
    try {
      linkSync(temp, next);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    } finally {
      unlinkSync(temp);
    }
    const record = readRecord(next, fundingShape);
    if (!record || record.accountId !== acct.id) throw new Error("ModelMarket funding account changed");
    const completion = readRecord(next + ".receipt", completedShape);
    if (completion) {
      this.verifyReceipt(record, completion.receipt);
      return;
    }
    await this.redeem(next, record, reserved + record.grossUnits <= this.dailyUnits);
  }
}
