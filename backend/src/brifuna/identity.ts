import { SelfAgent, SelfAgentVerifier } from "@selfxyz/agent-sdk";
import { BrifunaError, SELF_REGISTRY, type IdentityGate } from "./types.js";

// Paygrid's existing identity and Brifuna's dedicated signer may share one human.
// This policy is local to Brifuna; it does not change other Self verifiers.
export const BRIFUNA_SELF_AGENT_LIMIT = 2;

export class SelfGate implements IdentityGate {
  private verifier;
  private agent?: SelfAgent;
  constructor(key: string | undefined, rpcUrl: string) {
    this.agent = key ? new SelfAgent({ privateKey: key, registryAddress: SELF_REGISTRY, rpcUrl }) : undefined;
    this.verifier = SelfAgentVerifier.create().network("mainnet").registry(SELF_REGISTRY)
      .rpc(rpcUrl).requireSelfProvider().sybilLimit(BRIFUNA_SELF_AGENT_LIMIT).cacheTtl(0).maxAge(120_000)
      .rateLimit({ perMinute: 30 }).replayProtection().build();
  }
  async sign(path: string, body: string) {
    if (!this.agent) throw new BrifunaError(503, "SELF_SIGNER_MISSING", "El agente de compra no está configurado.");
    return this.agent.signRequest("POST", path, body);
  }
  async verify(path: string, body: string, headers: Record<string, string | undefined>) {
    const signature = headers["x-self-agent-signature"], timestamp = headers["x-self-agent-timestamp"];
    if (!signature || !timestamp)
      throw new BrifunaError(403, "SELF_REQUIRED", "Esta compra requiere un agente verificado por Self.");
    const result = await this.verifier.verify({ signature, timestamp, method: "POST", url: path, body });
    if (!result.valid || !result.agentAddress || result.agentId === undefined)
      throw new BrifunaError(403, "SELF_REJECTED", "El agente no tiene una identidad Self válida.");
    return {
      agentAddress: result.agentAddress, agentId: result.agentId.toString(),
      expiresAt: result.proofExpiresAt?.toISOString(),
    };
  }
}
