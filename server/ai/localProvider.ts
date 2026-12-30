import { portableChat } from "./stage1.ts";
import { unitCosts } from "./unitCosts.ts";
import { AIProviderError, type AIProvider } from "./types.ts";

const adapters = {default:"aven-general",lifePlanning:"aven-life",financiality:"aven-finance",wellness:"aven-wellness"};

export function localProvider(token:string):AIProvider {
  const workerPort = process.env.AVEN_RUN === "portable" ? 18796 : 18794;
  return {
    name:"local",
    async complete({mode,task,messages,signal,maxOutputTokens,thinkingLevel,deadlineMs}) {
      if (!mode || !task) throw new AIProviderError("bad_response","Missing local request parameters");
      if (workerPort === 18796 && task === "chat" && process.env.AVEN_STAGE1 !== "0") {
        return portableChat(token, mode, { messages, signal, maxOutputTokens, thinkingLevel, deadlineMs });
      }
      const costs=mode==="financiality"?unitCosts(messages.at(-1)?.content??""):null;
      const turns=messages.filter(m=>m.role!=="system");
      if (costs) turns.push({role:"user",content:"Verified calculation below. Only explain the general trade-off of buying in bulk in one sentence. Do not repeat numbers or rank the options.\n"+costs});
      try {
        const response=await fetch(`http://127.0.0.1:${workerPort}/generate`,{
          method:"POST",signal,redirect:"error",
          headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
          body:JSON.stringify({mode,task,messages:turns,detail:thinkingLevel==="high",limit:Math.min(maxOutputTokens,task==="extract"?512:thinkingLevel==="high"?352:240)})
        });
        if (!response.ok) throw new AIProviderError(response.status===429?"rate_limit":response.status===422?"blocked":"unavailable","Local adapter unavailable or request declined");
        const result=await response.json() as Record<string,unknown>;
        if (result.mode!==mode || result.adapter!==adapters[mode] || !result.loaded ||
            typeof result.content!=="string" || !result.content.trim() ||
            typeof result.sha!=="string" || !/^[a-f0-9]{64}$/.test(result.sha))
          throw new AIProviderError("bad_response","Invalid worker response");
        const explanation=costs && /[0-9$]|cheaper|less|more expensive|option [ab]\b/i.test(result.content) ? "Generated explanation withheld because it may conflict with the calculation." : result.content;
        return {content:costs ? costs+"\n\n"+explanation : explanation,model:result.adapter+"@"+result.sha,finishReason:"stop"};
      } catch(error) {
        if (signal.aborted || error instanceof AIProviderError) throw error;
        throw new AIProviderError("unavailable","Local worker offline");
      }
    }
  };
}
