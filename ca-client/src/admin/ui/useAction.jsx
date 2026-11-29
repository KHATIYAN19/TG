/* const { open, dialog } = useAction(reload);  open(someAction)  ...  {dialog} */
import { useCallback, useState } from "react";

import ActionDialog from "./ActionDialog.jsx";
import { useToast } from "./Toast.jsx";

export const useAction = (afterDone) => {
  const [action, setAction] = useState(null);
  const toast = useToast();

  const dialog = action && (
    <ActionDialog
      action={action}
      onClose={(failed) => {
        setAction(null);
        // After a failure (for example CONFLICT) the screen may be out of date: load it again.
        if (failed) afterDone?.();
      }}
      onDone={(message, result) => {
        setAction(null);
        if (message) toast(message, result?.emailSent === false || result?.failed ? "warn" : "success");
        if (action.after) action.after(result);
        else afterDone?.(result);
      }}
    />
  );
  return { open: useCallback((next) => setAction(next), []), dialog };
};
