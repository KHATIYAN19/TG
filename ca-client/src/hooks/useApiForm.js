/*
  react-hook-form + zod, plus the server's answer: field errors go under their fields, everything
  else becomes `failure` for the message box.
*/
import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";

export const useApiForm = (schema, defaultValues) => {
  const form = useForm({ resolver: zodResolver(schema), defaultValues, mode: "onTouched" });
  const [failure, setFailure] = useState(null);

  const submit = (task) =>
    form.handleSubmit(async (values) => {
      setFailure(null);
      try {
        await task(values);
      } catch (error) {
        if (!error.code) console.error(error);
        for (const issue of error.issues || []) {
          if (issue.path in values) form.setError(issue.path, { message: issue.message });
        }
        setFailure(error);
      }
    });

  return {
    ...form,
    errors: form.formState.errors,
    busy: form.formState.isSubmitting,
    failure,
    setFailure,
    submit,
  };
};
