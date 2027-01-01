import { graphqlErrorMessage } from "../../../core/graphql/errors";
import { toast } from "../../../shared/toast";
import { useSetMyReadReceipts } from "../api/readReceipts";

/** Saves the person's choice about read receipts, with a toast when it could not be saved. */
export function useSaveReadReceipts() {
  const { mutate, isPending } = useSetMyReadReceipts();
  return {
    save: (on: boolean) =>
      mutate(on, {
        onError: (err) => toast.error(graphqlErrorMessage(err, "Could not save your choice")),
      }),
    isSaving: isPending,
  };
}
