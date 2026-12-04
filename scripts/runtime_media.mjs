export function runtimeAssetPaths(entry) {
  return [
    ...(entry.variants ?? []).map((variant) => variant?.path),
    entry.hero_film?.path,
    entry.hero_film?.poster,
    entry.poster,
    ...(entry.reduced_stills ?? []),
    ...(entry.proof_layers ?? []).map((layer) => layer?.path),
  ].filter(Boolean);
}

export function validateHeroFilmRegistration(asset, receipt) {
  const film = asset?.hero_film;
  if (!film) return [];
  const errors = [];
  if (film.codec !== "h264") errors.push(`${asset.cue_id}: hero film must use h264`);
  if (film.presentation_only !== true) errors.push(`${asset.cue_id}: hero film must be presentation only`);
  if (film.evidence_authority !== false) errors.push(`${asset.cue_id}: hero film cannot claim evidence authority`);
  if (receipt?.cue_id !== asset.cue_id) errors.push(`${asset.cue_id}: hero-film receipt cue differs`);
  if (receipt?.event_type !== asset.event_type) errors.push(`${asset.cue_id}: hero-film receipt event differs`);
  if (receipt?.presentation_only !== true || receipt?.evidence_authority !== false) {
    errors.push(`${asset.cue_id}: hero-film receipt authority flags differ`);
  }
  if (receipt?.export?.path !== `web/public/${film.path}`) errors.push(`${asset.cue_id}: hero film path differs from its receipt`);
  if (receipt?.poster?.path !== `web/public/${film.poster}`) errors.push(`${asset.cue_id}: hero film poster differs from its receipt`);
  return errors;
}
