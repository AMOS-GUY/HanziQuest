"use client";

import { useState, useTransition } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Loader2 } from "lucide-react";
import { registerAction } from "@/features/authentication/actions";
import Link from "next/link";
import { registerFormSchema, type RegisterFormInput } from "@/lib/validation/auth";
import { Alert } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FormField } from "@/components/forms/form-field";
import { MINIMUM_AGE } from "@/features/legal/age";

export function RegisterForm({
  inviteRequired = false,
  defaultInvite = "",
}: {
  inviteRequired?: boolean;
  defaultInvite?: string;
}) {
  const [serverError, setServerError] = useState<string>();
  const [pending, startTransition] = useTransition();
  const form = useForm<RegisterFormInput>({
    resolver: zodResolver(registerFormSchema),
    defaultValues: {
      displayName: "",
      email: "",
      password: "",
      confirmAge: false as true,
      acceptTerms: false as true,
      inviteCode: defaultInvite,
    },
  });

  const onSubmit = form.handleSubmit((values) => {
    setServerError(undefined);
    startTransition(async () => {
      const result = await registerAction(values);
      if (!result) return;
      if (result.error) setServerError(result.error);
      for (const [field, messages] of Object.entries(result.fieldErrors ?? {})) {
        form.setError(field as keyof RegisterFormInput, { message: messages[0] });
      }
    });
  });

  const { errors } = form.formState;
  return (
    // method="post": a submit before hydration must never put the password in the URL.
    <form method="post" onSubmit={onSubmit} noValidate className="flex flex-col gap-4">
      {serverError ? <Alert variant="error">{serverError}</Alert> : null}
      {inviteRequired ? (
        <FormField
          id="inviteCode"
          label="Invite code"
          hint="For example HQ-7K2QD-M4XRW. Upper or lower case both work."
          error={errors.inviteCode?.message}
        >
          <Input
            autoComplete="off"
            autoCapitalize="characters"
            spellCheck={false}
            {...form.register("inviteCode")}
          />
        </FormField>
      ) : null}
      <FormField id="displayName" label="Your name" error={errors.displayName?.message}>
        <Input autoComplete="name" {...form.register("displayName")} />
      </FormField>
      <FormField id="email" label="Email" error={errors.email?.message}>
        <Input type="email" autoComplete="email" inputMode="email" {...form.register("email")} />
      </FormField>
      <FormField
        id="password"
        label="Password"
        hint="At least 10 characters."
        error={errors.password?.message}
      >
        <Input type="password" autoComplete="new-password" {...form.register("password")} />
      </FormField>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 size-5 shrink-0"
            aria-invalid={errors.confirmAge ? true : undefined}
            aria-describedby={errors.confirmAge ? "confirmAge-error" : undefined}
            {...form.register("confirmAge")}
          />
          <span>I confirm that I am at least {MINIMUM_AGE} years old.</span>
        </label>
        {errors.confirmAge ? (
          <p id="confirmAge-error" className="text-danger text-sm font-semibold">
            {errors.confirmAge.message}
          </p>
        ) : null}
      </div>
      <div className="flex flex-col gap-1">
        <label className="flex items-start gap-2 text-sm">
          <input
            type="checkbox"
            className="accent-primary mt-0.5 size-5 shrink-0"
            aria-invalid={errors.acceptTerms ? true : undefined}
            aria-describedby={errors.acceptTerms ? "acceptTerms-error" : undefined}
            {...form.register("acceptTerms")}
          />
          <span>
            I&apos;m joining the HanziQuest beta and agree to the{" "}
            <Link href="/terms" target="_blank" className="text-primary font-bold underline">
              beta terms
            </Link>{" "}
            and{" "}
            <Link href="/privacy" target="_blank" className="text-primary font-bold underline">
              privacy notice
            </Link>
            .
          </span>
        </label>
        {errors.acceptTerms ? (
          <p id="acceptTerms-error" className="text-danger text-sm font-semibold">
            {errors.acceptTerms.message}
          </p>
        ) : null}
      </div>
      <Button type="submit" size="lg" disabled={pending} className="mt-2">
        {pending ? <Loader2 className="animate-spin" aria-hidden /> : null}
        {pending ? "Creating account…" : "Create account"}
      </Button>
    </form>
  );
}
