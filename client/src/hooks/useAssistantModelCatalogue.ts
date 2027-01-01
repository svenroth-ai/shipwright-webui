import { useQuery } from "@tanstack/react-query";
import { fetchAssistantModelCatalogue, fetchEffectiveAssistantModels } from "../lib/assistantWizardApi";

export function useAssistantModelCatalogue(enabled = true) {
  return useQuery({
    queryKey: ["org", "assistants", "model-catalogue"],
    queryFn: fetchAssistantModelCatalogue,
    enabled,
    staleTime: 30_000,
    retry: false,
  });
}


export function useEffectiveAssistantModels(assistantId?: string, enabled = true) {
  return useQuery({
    queryKey: ["org", "assistants", "model-options", assistantId ?? null],
    queryFn: () => fetchEffectiveAssistantModels(assistantId),
    enabled, retry: false, staleTime: 0,
  });
}
