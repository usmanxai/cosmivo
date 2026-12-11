-- Cosmivo Public Demo Requests Table & Strict RLS Guard

CREATE TABLE IF NOT EXISTS public.demo_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id TEXT NOT NULL UNIQUE,
  full_name TEXT NOT NULL,
  work_email TEXT NOT NULL,
  company TEXT NOT NULL,
  phone TEXT NOT NULL,
  preferred_language TEXT NOT NULL DEFAULT 'en-IN' CHECK (preferred_language IN ('en-IN', 'hi-IN', 'te-IN')),
  use_case TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'received' CHECK (status IN ('received', 'contacted', 'scheduled', 'archived')),
  source TEXT NOT NULL DEFAULT 'website_book_demo',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_demo_requests_created_at
  ON public.demo_requests(created_at DESC);

CREATE INDEX IF NOT EXISTS idx_demo_requests_work_email
  ON public.demo_requests(work_email);

-- Protect prospect contact PII: deny direct anon/authenticated PostgREST access;
-- server control plane (service_role / Postgres backend) mediates reads and writes.
ALTER TABLE public.demo_requests ENABLE ROW LEVEL SECURITY;
