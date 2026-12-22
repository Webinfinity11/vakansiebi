/* CV base access has two sources: an administrator's grant, and a SUPER VIP placement
   that is running now. Internal SQL aliases only; `profile` is a company_profiles row. */
const superVip = (profile: string, running: boolean) => `EXISTS(
  SELECT 1 FROM company_job_ownership pj JOIN jobs pv ON pv.id=pj.job_id
  WHERE pj.company_key=${profile}.company_key AND pv.placement_tier='premium'
    AND pv.placement_expires_at${running ? '>now()' : ' IS NOT NULL'})`;

export const superVipOpensCvBase = (profile: string) => superVip(profile, true);

export const cvBaseAccess = (profile: string) =>
  `(${profile}.cv_base_enabled OR ${superVip(profile, true)})`;

/** People already taken from the base stay with the company after its SUPER VIP ends. */
export const cvBaseKept = (profile: string) =>
  `(${profile}.cv_base_enabled OR ${superVip(profile, false)})`;
