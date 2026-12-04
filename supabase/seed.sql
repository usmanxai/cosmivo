-- Cosmivo Supabase Seed Data (P0 Supported Multilingual Voice Presets — FR-06)
INSERT INTO public.voices (provider, provider_voice_id, display_name, locale, language_label, style, enabled)
VALUES
  ('sarvam', 'sarvam-meera-en', 'Meera (English - India)', 'en-IN', 'English (India)', 'Warm, clear professional', TRUE),
  ('sarvam', 'sarvam-arvind-en', 'Arvind (English - India)', 'en-IN', 'English (India)', 'Calm, authoritative', TRUE),
  ('sarvam', 'sarvam-ananya-hi', 'Ananya (Hindi)', 'hi-IN', 'Hindi', 'Conversational polite', TRUE),
  ('sarvam', 'sarvam-kabir-hi', 'Kabir (Hindi)', 'hi-IN', 'Hindi', 'Steady consultative', TRUE),
  ('sarvam', 'sarvam-kavya-te', 'Kavya (Telugu)', 'te-IN', 'Telugu', 'Natural courteous', TRUE),
  ('sarvam', 'sarvam-siddharth-te', 'Siddharth (Telugu)', 'te-IN', 'Telugu', 'Clear structured', TRUE)
ON CONFLICT (provider, provider_voice_id, locale) DO NOTHING;
