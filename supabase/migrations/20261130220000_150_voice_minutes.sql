-- 150: the voice minutes of a period (owner's decision of 30.11.2026): premium 240 for the dictation and the
-- listening together, basic 100 of dictation; were 120 and 60. The numbers of the app are in plans.ts; a test keeps
-- the two the same.
UPDATE public.usage_tier_limits
SET voice_seconds_limit = CASE tier WHEN 'basic' THEN 6000 WHEN 'premium' THEN 14400 ELSE 0 END;
