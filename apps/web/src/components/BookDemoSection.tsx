'use client';

import { useState, type FormEvent } from 'react';
import { ArrowRight, CalendarCheck, CheckCircle2 } from 'lucide-react';
import { Button } from '@/components/ui/primitives';
import { ApiClientError, apiFetch } from '@/lib/api';

type LocaleOption = 'en-IN' | 'hi-IN' | 'te-IN';

const LANGUAGE_OPTIONS: readonly { value: LocaleOption; label: string }[] = [
  { value: 'en-IN', label: 'English (India)' },
  { value: 'hi-IN', label: 'Hindi (हिन्दी)' },
  { value: 'te-IN', label: 'Telugu (తెలుగు)' },
] as const;

interface DemoSubmitResponse {
  request_id: string;
  status: string;
  preferred_language: LocaleOption;
  submitted_at: string;
}

export function BookDemoSection() {
  const [fullName, setFullName] = useState('');
  const [workEmail, setWorkEmail] = useState('');
  const [company, setCompany] = useState('');
  const [phone, setPhone] = useState('');
  const [preferredLanguage, setPreferredLanguage] = useState<LocaleOption>('en-IN');
  const [useCase, setUseCase] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [submitted, setSubmitted] = useState<DemoSubmitResponse | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);

    try {
      const res = await apiFetch<DemoSubmitResponse>('/public/demo-requests', {
        method: 'POST',
        body: {
          full_name: fullName.trim(),
          work_email: workEmail.trim(),
          company: company.trim(),
          phone: phone.trim(),
          preferred_language: preferredLanguage,
          use_case: useCase.trim(),
        },
      });
      setSubmitted(res);
    } catch (err) {
      if (err instanceof ApiClientError) {
        setErrorMsg(err.message);
      } else {
        setErrorMsg(
          'Could not reach the demo booking service right now. Please try again in a moment.',
        );
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetForm() {
    setSubmitted(null);
    setErrorMsg(null);
    setFullName('');
    setWorkEmail('');
    setCompany('');
    setPhone('');
    setUseCase('');
  }

  return (
    <section id="book-demo" className="border-t border-[#DDD6C8] bg-[#FFFFFF] py-16 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid gap-10 rounded-[28px] border border-[rgba(23,63,50,0.12)] bg-[#FAF5EC] p-6 sm:p-10 lg:grid-cols-12 lg:items-center">
          <div className="lg:col-span-5">
            <div className="font-mono text-xs font-semibold uppercase tracking-[0.14em] text-[#2F6B4F]">
              BOOK DEMO
            </div>
            <h2 className="mt-2 font-display text-2xl font-bold leading-tight text-[#173F32] sm:text-3xl">
              See Cosmivo handle live calls for your team
            </h2>
            <p className="mt-3 text-sm leading-relaxed text-[#4E5E55] sm:text-base">
              Walk through multilingual AI voice workflows in English, Hindi, or Telugu, compliance
              pre-dial checks, and CRM outcome syncing tailored to your calling volume.
            </p>

            <ul className="mt-6 space-y-2.5 text-sm text-[#173F32]">
              <li className="flex items-center gap-2">
                <CalendarCheck className="h-4 w-4 shrink-0 text-[#2F6B4F]" aria-hidden="true" />
                <span>20-minute guided live workflow walkthrough</span>
              </li>
              <li className="flex items-center gap-2">
                <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2F6B4F]" aria-hidden="true" />
                <span>Custom voice, prompt, and TRAI/consent review</span>
              </li>
            </ul>
          </div>

          <div className="lg:col-span-7">
            <div className="rounded-2xl border border-[rgba(23,63,50,0.12)] bg-[#FFFFFF] p-5 sm:p-6">
              {submitted ? (
                <div className="py-4 text-center sm:text-left">
                  <div className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-[#E6F2EB] text-[#2F6B4F]">
                    <CheckCircle2 className="h-6 w-6" aria-hidden="true" />
                  </div>
                  <h3 className="mt-4 font-display text-xl font-bold text-[#173F32]">
                    Demo request received
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#4E5E55]">
                    Thank you, {fullName.trim() || 'there'}. Our team will follow up at{' '}
                    <span className="font-medium text-[#173F32]">{workEmail.trim()}</span> to
                    schedule your Cosmivo walkthrough.
                  </p>
                  <div className="mt-4 inline-flex items-center gap-2 rounded-lg border border-[#DDD6C8] bg-[#FAF4EA] px-3 py-1.5 font-mono text-xs text-[#173F32]">
                    Reference ID: {submitted.request_id}
                  </div>
                  <div className="mt-6">
                    <Button type="button" variant="outline" onClick={resetForm}>
                      Submit another demo request
                    </Button>
                  </div>
                </div>
              ) : (
                <form onSubmit={handleSubmit} className="space-y-4">
                  {errorMsg ? (
                    <div
                      role="alert"
                      className="rounded-xl border border-[#F0BDB7] bg-[#FCEAE8] px-3.5 py-2.5 text-xs font-medium text-[#8C2318]"
                    >
                      {errorMsg}
                    </div>
                  ) : null}

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="demo-full-name"
                        className="block text-xs font-semibold text-[#173F32]"
                      >
                        Full Name
                      </label>
                      <input
                        id="demo-full-name"
                        required
                        minLength={2}
                        value={fullName}
                        onChange={(e) => setFullName(e.target.value)}
                        placeholder="Arjun Sharma"
                        className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="demo-work-email"
                        className="block text-xs font-semibold text-[#173F32]"
                      >
                        Work Email
                      </label>
                      <input
                        id="demo-work-email"
                        type="email"
                        required
                        value={workEmail}
                        onChange={(e) => setWorkEmail(e.target.value)}
                        placeholder="arjun@company.com"
                        className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                      />
                    </div>
                  </div>

                  <div className="grid gap-4 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="demo-company"
                        className="block text-xs font-semibold text-[#173F32]"
                      >
                        Company
                      </label>
                      <input
                        id="demo-company"
                        required
                        minLength={2}
                        value={company}
                        onChange={(e) => setCompany(e.target.value)}
                        placeholder="Acme Healthcare"
                        className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="demo-phone"
                        className="block text-xs font-semibold text-[#173F32]"
                      >
                        Phone / WhatsApp
                      </label>
                      <input
                        id="demo-phone"
                        type="tel"
                        required
                        minLength={7}
                        value={phone}
                        onChange={(e) => setPhone(e.target.value)}
                        placeholder="+91 98765 43210"
                        className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                      />
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="demo-language"
                      className="block text-xs font-semibold text-[#173F32]"
                    >
                      Preferred Demo Language
                    </label>
                    <select
                      id="demo-language"
                      value={preferredLanguage}
                      onChange={(e) => setPreferredLanguage(e.target.value as LocaleOption)}
                      className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                    >
                      {LANGUAGE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="demo-use-case"
                      className="block text-xs font-semibold text-[#173F32]"
                    >
                      Calling Use Case <span className="font-normal text-[#61766B]">(optional)</span>
                    </label>
                    <textarea
                      id="demo-use-case"
                      rows={2}
                      value={useCase}
                      onChange={(e) => setUseCase(e.target.value)}
                      placeholder="Lead callbacks, appointment reminders, or campaign follow-ups..."
                      className="mt-1.5 w-full rounded-lg border border-[#DDD6C8] bg-[#FFFFFF] px-3 py-2 text-sm text-[#111111]"
                    />
                  </div>

                  <div className="pt-1">
                    <Button type="submit" size="lg" loading={submitting} className="w-full sm:w-auto">
                      <span>Book Demo</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
