import { encodeFunctionData, parseAbi, concat } from "viem";
import { toDataSuffix } from "@celo/attribution-tags";
const uri=process.argv[2];
if(!uri || !uri.startsWith("https://"))throw new Error("Pass the published HTTPS agent-registration.json URI.");
const data=encodeFunctionData({
  abi:parseAbi(["function register(string agentURI) returns (uint256)"]),
  functionName:"register",args:[uri],
});
// Unsigned request only. The client retains wallet control and signs outside this CLI.
console.log(JSON.stringify({
  chainId:42220,to:"0x8004A169FB4a3325136EB29fA0ceB6D2e539a432",
  data:concat([data,toDataSuffix(["celo_ae5b04e775d0"])]),value:"0",
  sendsTransactions:false,
},null,2));
