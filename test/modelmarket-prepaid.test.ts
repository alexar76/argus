import { generateKeyPairSync, sign } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { base } from "viem/chains";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { AimarketConsumer } from "../src/economy/aimarket.js";
import { canonicalize } from "../src/economy/aimarket-mandate.js";
import { ModelMarketPrepaid } from "../src/economy/modelmarket-prepaid.js";

const key = `0x${"3a".repeat(32)}` as const;
const wallet = privateKeyToAccount(key);
const hub = "https://modelmarket.dev";
const payTo = `0x${"42".repeat(20)}`;
const sponsor = `0x${"23".repeat(20)}`;
const usdc = "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913";
const account = "acct_1234abcd";
const protocol = "base-usdc-sponsored-topup/1";
const output = { success: true, result: { city: "Berlin" }, price_usd: 0.002, receipt: { nonce: "rcpt_one" } };
const call = { product_id: "weather-witness", capability_id: "weather.witness@v1",
  source_hub: "local", input: { city: "Berlin" }, max_price_usd: 0.002 };
const log = { info() {}, debug() {}, warn() {}, error() {}, child() { return this; } };

function rig(start = 0, dailyTopupUsd = "0.101") {
  const stateDir = mkdtempSync(join(tmpdir(), "argus-prepaid-"));
  const file = join(stateDir, "key");
  writeFileSync(file, "aimk_dedicated_test", { mode: 0o600 });
  const signer = generateKeyPairSync("ed25519");
  const hubPublicKey = signer.publicKey.export({ format: "der", type: "spki" }).subarray(-32).toString("base64");
  const policy = { apiKeyFile: file, hubPublicKey, depositWallet: payTo, maxCallUsd: "0.01",
    topupUsd: "0.10", maxGasFeeUsdc: "0.001", dailyTopupUsd };
  const make = () => new ModelMarketPrepaid(policy, stateDir, key);
  const counters = { calls: 0, quote: 0, redemption: 0, transfer: 0 };
  const nonces = new Set<string>();
  const captured: unknown[] = [];
  let balance = start;
  let drop = false;
  let tamper = false;
  let creditEligible = true;
  let allowTopup = true;
  let loseInvoke = false;
  let baseAvailable: number | undefined;
  function signed(doc: Record<string, unknown>) {
    return { ...doc, signature: { algorithm: "ed25519", public_key: hubPublicKey,
      value: sign(null, Buffer.from(canonicalize(doc)), signer.privateKey).toString("base64") } };
  }
  vi.stubGlobal("fetch", async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    expect(url.origin).toBe(hub);
    expect(init?.redirect).toBe("error");
    const headers = new Headers(init?.headers);
    const body = init?.body == null ? {} : JSON.parse(String(init.body));
    const path = url.pathname.replace("/ai-market/v2", "");
    if (path === "/search") {
      expect(headers.has("X-API-Key")).toBe(false);
      return Response.json({ matches: [{ ...call, name: "Weather witness", price_per_call_usd: 0.002,
        credits_eligible: creditEligible, offerable: true, trust_score: 0.7 }] });
    }
    expect(headers.get("X-API-Key")).toBe("aimk_dedicated_test");
    if (path === "/invoke") {
      counters.calls++;
      expect(headers.get("Idempotency-Key")).toMatch(/^[a-f0-9-]{36}(:funded)?$/);
      captured.push(body);
      const needed = balance < (body.subcontract?.allowance_usd ?? 0) ? body.subcontract.allowance_usd : 0.002;
      const available = baseAvailable ?? balance;
      if (available < needed) return Response.json({
        error: "payment_required", needed, balance: available,
        ...(baseAvailable === undefined ? {} : { credit_backing: "base_usdc" }),
      }, { status: 402 });
      balance -= 0.002;
      if (loseInvoke) throw new Error("transport lost after delivery");
      return Response.json(output);
    }
    if (path === "/account") return Response.json({ account_id: account, balance_usd: balance,
      base_available_usd: baseAvailable, status: "active" });
    if (path === "/account/topup/sponsored") {
      counters.quote++;
      expect(body).toMatchObject({ amount_usd: "0.10", max_fee_usdc: "0.001", payer: wallet.address });
      const nonce = "0x" + counters.quote.toString(16).padStart(64, "0");
      return Response.json(signed({
        protocol, account_id: account, nonce, net_min_usdc: "0.10", max_fee_usdc: "0.00100",
        gross_usdc: "0.101000", gas_payer: sponsor, redeem_path: `/ai-market/v2/topups/${nonce}/sponsored`,
        authorization: {
          primaryType: "TransferWithAuthorization",
          domain: { name: "USD Coin", version: "2", chainId: base.id, verifyingContract: usdc },
          types: {
            EIP712Domain: [{ name: "name", type: "string" }, { name: "version", type: "string" },
              { name: "chainId", type: "uint256" }, { name: "verifyingContract", type: "address" }],
            TransferWithAuthorization: [{ name: "from", type: "address" }, { name: "to", type: "address" },
              { name: "value", type: "uint256" }, { name: "validAfter", type: "uint256" },
              { name: "validBefore", type: "uint256" }, { name: "nonce", type: "bytes32" }],
          },
          message: { from: wallet.address, to: tamper ? sponsor : payTo, value: "101000", validAfter: "0",
            validBefore: String(Math.floor(Date.now() / 1000) + 600), nonce },
        },
      }));
    }
    if (path.endsWith("/sponsored")) {
      counters.redemption++;
      const nonce = path.split("/")[2];
      if (!allowTopup) return Response.json({ error: "declined" }, { status: 403 });
      if (!nonces.has(nonce)) {
        expect(body.authorization_signature).toMatch(/^0x[0-9a-f]{130}$/);
        nonces.add(nonce);
        counters.transfer++;
        balance += 0.10024;
        if (baseAvailable !== undefined) baseAvailable += 0.10024;
      }
      if (drop) { drop = false; throw new Error("transport lost after top-up"); }
      return Response.json({ receipt: signed({
        protocol, receipt_id: `topup:base:${nonce}`, account_id: account, nonce,
        tx_hash: "0x" + "1".repeat(64), payer: wallet.address.toLowerCase(), pay_to: payTo,
        chain_id: 8453, asset: usdc, gross_units: "101000", credited_mc: 10024, max_fee_mc: 100,
        sponsor: { gas_payer: sponsor, fee_mc: 76 },
      }) });
    }
    throw new Error("unexpected path " + path);
  });
  const prepaid = make();
  return { prepaid, make, counters, captured, stateDir, policy, balance: (v: number) => { balance = v; },
    baseAvailable: (v: number) => { baseAvailable = v; },
    drop: () => { drop = true; }, tamper: () => { tamper = true; }, loseInvoke: () => { loseInvoke = true; },
    rejectTopup: () => { allowTopup = false; }, ineligible: () => { creditEligible = false; },
    consumer: (extra: object = {}) => new AimarketConsumer({
      hubUrl: hub, walletKey: key, affiliate: "argus", verifyTee: false, verifyOutputs: false,
      defaultDepositUsd: 1, minHubTrust: 0.25, token: "USDC", chain: "base", log, prepaid, ...extra,
    }),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("ModelMarket prepaid", () => {
  it("uses the existing balance and caps the purchase at the selected catalogue price", async () => {
    const r = rig(0.10);
    const answer = await r.consumer().invoke("weather.witness@v1", { city: "Berlin" });
    expect(answer).toMatchObject({ ok: true, priceUsd: 0.002, receipt: output.receipt, paymentRail: "modelmarket_credits" });
    expect(r.captured).toEqual([call]);
    expect(r.counters).toEqual({ calls: 1, quote: 0, redemption: 0, transfer: 0 });
  });

  it("recharges only on insufficient credit, retries one call and applies the rolling limit", async () => {
    const r = rig();
    expect((await r.prepaid.invoke(call)).status).toBe(200);
    expect(r.counters).toEqual({ calls: 2, quote: 1, redemption: 1, transfer: 1 });
    r.balance(0);
    await expect(r.make().invoke(call)).rejects.toThrow("daily top-up limit");
    expect(r.counters.transfer).toBe(1);
    expect(r.counters.quote).toBe(1);
  });

  it("funds an allowance refusal within the combined purchase ceiling", async () => {
    const r = rig();
    const withAllowance = { ...call, subcontract: { allowance_usd: 0.008, max_depth: 1 } };
    expect((await r.prepaid.invoke(withAllowance)).status).toBe(200);
    expect(r.captured).toEqual([withAllowance, withAllowance]);
    expect(r.counters.transfer).toBe(1);
    await expect(r.prepaid.invoke({ ...call, subcontract: { allowance_usd: 0.009 } }))
      .rejects.toThrow("exceeds the prepaid call limit");
    expect(r.counters.calls).toBe(2);
  });

  it("recharges the Base-backed balance when a purchase cannot spend a grant", async () => {
    const r = rig(0.10);
    r.baseAvailable(0);
    expect((await r.prepaid.invoke(call)).status).toBe(200);
    expect(r.counters).toEqual({ calls: 2, quote: 1, redemption: 1, transfer: 1 });
  });

  it("allows three full authorizations under 0.303 USDC and refuses a fourth", async () => {
    const r = rig(0, "0.303");
    for (let i = 0; i < 3; i++) {
      r.balance(0);
      expect((await r.make().invoke(call)).status).toBe(200);
    }
    r.balance(0);
    await expect(r.make().invoke(call)).rejects.toThrow("daily top-up limit");
    expect(r.counters.transfer).toBe(3);
    expect(r.counters.quote).toBe(3);
  });

  it("resumes a durable authorization after losing the top-up response", async () => {
    const r = rig();
    r.drop();
    await expect(r.prepaid.invoke(call)).rejects.toThrow("transport lost");
    expect(r.counters.transfer).toBe(1);
    // Other approved calls may use the credited balance before the original
    // worker resumes. Force the next call down the pending recovery path.
    r.balance(0.001);
    const recovered = await r.make().invoke(call);
    expect(recovered.status).toBe(402);
    expect(r.counters.quote).toBe(1);
    expect(r.counters.redemption).toBe(2);
    expect(r.counters.transfer).toBe(1);
    const dir = join(r.stateDir, readdirSync(r.stateDir).find((name) => name.startsWith("modelmarket-funding-"))!);
    expect(readdirSync(dir).filter((name) => name.endsWith(".receipt"))).toHaveLength(1);
    expect(readFileSync(join(dir, "000000000001.funding"), "utf8")).not.toContain(key);
  });

  it("does not submit a signed quote with the wrong custody wallet or a zero daily limit", async () => {
    const r = rig();
    r.tamper();
    await expect(r.prepaid.invoke(call)).rejects.toThrow("differs from the funding policy");
    expect(r.counters.redemption).toBe(0);
    const off = rig(0, "0");
    expect((await off.prepaid.invoke(call)).status).toBe(402);
    expect(off.counters.quote).toBe(0);
  });

  it("does not retry after an ambiguous paid call", async () => {
    const r = rig(0.10);
    r.loseInvoke();
    await expect(r.prepaid.invoke(call)).rejects.toThrow("transport lost");
    expect(r.counters).toEqual({ calls: 1, quote: 0, redemption: 0, transfer: 0 });
  });

  it("reserves one durable authorization across simultaneous workers", async () => {
    const r = rig(0, "0.202");
    const both = await Promise.all([r.prepaid.invoke(call), r.make().invoke(call)]);
    expect(both.map((x) => x.status)).toEqual([200, 200]);
    expect(r.counters.transfer).toBe(1);
    const dirs = readdirSync(r.stateDir).filter((name) => name.startsWith("modelmarket-funding-"));
    expect(dirs).toHaveLength(1);
    expect(readdirSync(join(r.stateDir, dirs[0])).filter((file) => file.endsWith(".funding"))).toHaveLength(1);
  });

  it("keeps a failed, signed quote pending instead of opening a second one", async () => {
    const r = rig(0, "0.202");
    r.rejectTopup();
    await expect(r.prepaid.invoke(call)).rejects.toThrow("top-up pending");
    await expect(r.make().invoke(call)).rejects.toThrow("top-up pending");
    expect(r.counters.quote).toBe(1);
    expect(r.counters.redemption).toBe(2);
  });
});
