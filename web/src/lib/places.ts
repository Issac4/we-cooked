import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { Place, type PlaceInput } from '@wecooked/shared';
import { api } from './api';
import { queryKeys } from './queryKeys';

export function usePlaces(enabled = true) {
  return useQuery({ queryKey: queryKeys.places, queryFn: ({ signal }) => api.get('/places', z.array(Place), { signal }), enabled });
}

export const placesApi = {
  create: (input: PlaceInput) => api.post('/places', input),
  update: ({ id, ...input }: PlaceInput & { id: number }) => api.patch(`/places/${id}`, input),
  merge: ({ id, into }: { id: number; into: number }) => api.post(`/places/${id}/merge`, { into }),
  remove: (id: number) => api.del(`/places/${id}`),
};

/** Place changes show on the plan too (names, links), so both refresh. */
export function usePlaceMutation<T>(fn: (vars: T) => Promise<unknown>) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: fn,
    onSettled: () => {
      qc.invalidateQueries({ queryKey: queryKeys.places });
      qc.invalidateQueries({ queryKey: queryKeys.plan.all });
    },
  });
}
