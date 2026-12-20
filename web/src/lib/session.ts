import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MeResponse, type Me } from '@wecooked/shared';
import { api } from './api';
import { queryKeys } from './queryKeys';

/** The signed-in member, or null for guests. */
export function useMe() {
  const query = useQuery({
    queryKey: queryKeys.me,
    queryFn: ({ signal }) => api.get('/auth/me', MeResponse, { signal }),
    staleTime: 5 * 60_000,
  });
  return { me: query.data?.user ?? null, loading: query.isPending, query };
}

/** Call after any request that signs this device in or changes the member. */
export function useSetMe() {
  const qc = useQueryClient();
  return (user: Me | null) => {
    qc.setQueryData(queryKeys.me, { user } satisfies MeResponse);
  };
}

export function useLogout() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => api.post('/auth/logout'),
    onSuccess: () => {
      qc.clear();
      qc.setQueryData(queryKeys.me, { user: null } satisfies MeResponse);
    },
  });
}
