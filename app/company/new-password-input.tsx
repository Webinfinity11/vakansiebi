"use client";
import { useState } from "react";
import { Eye, EyeOff } from "lucide-react";

/* One field with a show button instead of typing the password twice; the length
   rule appears only once the password is actually too short. */
export function NewPasswordInput() {
  const [short, setShort] = useState(false);
  const [shown, setShown] = useState(false);
  const check = (input: HTMLInputElement) =>
    setShort(input.value.length > 0 && input.value.length < 8);
  return (
    <>
      <span className="cp-password-field">
        <input
          className="cp-input"
          name="password"
          type={shown ? "text" : "password"}
          autoComplete="new-password"
          required
          minLength={8}
          maxLength={128}
          placeholder="სულ მცირე 8 სიმბოლო"
          spellCheck={false}
          aria-invalid={short || undefined}
          aria-describedby={short ? "cp-password-short" : undefined}
          onBlur={(e) => check(e.currentTarget)}
          onInvalid={(e) => check(e.currentTarget)}
          onChange={(e) => {
            if (short) check(e.currentTarget);
          }}
        />
        <button
          type="button"
          className="cp-password-toggle"
          aria-label={shown ? "პაროლის დამალვა" : "პაროლის ჩვენება"}
          aria-pressed={shown}
          onClick={() => setShown(!shown)}
        >
          {shown ? <EyeOff size={16} /> : <Eye size={16} />}
        </button>
      </span>
      {short && (
        <small id="cp-password-short" className="cp-field-error">
          სულ მცირე 8 სიმბოლო</small>
      )}
    </>
  );
}
