-- Allow X / Twitter profile URLs on contractor social profiles.

alter table public.contractor_social_profiles
  drop constraint if exists contractor_social_profiles_platform_check;

alter table public.contractor_social_profiles
  add constraint contractor_social_profiles_platform_check
  check (platform in (
    'facebook', 'instagram', 'tiktok', 'youtube', 'yelp', 'google',
    'houzz', 'angi', 'thumbtack', 'linkedin', 'twitter', 'other'
  ));
