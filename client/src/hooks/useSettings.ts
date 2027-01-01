import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { apiFetch, apiPut } from '../lib/api';
import type { GlobalSettings } from '../types';

export function useSettings() {
  return useQuery({
    queryKey: ['settings'],
    queryFn: () => apiFetch<GlobalSettings>('/settings'),
  });
}

export function useSaveSettings() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (settings: Partial<GlobalSettings>) =>
      apiPut<GlobalSettings>('/settings', settings),
    onSuccess: (_data, change) => {
      queryClient.invalidateQueries({ queryKey: ['settings'] });
      if ("defaultModel" in change || "defaultLearningModel" in change) {
        void queryClient.invalidateQueries({ queryKey: ["org", "assistants", "model-options"] });
        void queryClient.invalidateQueries({ queryKey: ["assistant-chats", "options"] });
      }
    },
  });
}
