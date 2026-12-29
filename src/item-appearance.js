const themes = {
  popcorn: 'healing',
  vip_ticket: 'healing',
  directors_clapper: 'healing',
  energy_drink: 'healing',
  big_popcorn: 'healing',
  season_pass: 'healing',
  combo_pack: 'healing',
  rewind: 'healing',
  stunt_medkit: 'healing',

  second_take: 'defense',
  stunt_double: 'defense',
  low_budget: 'defense',
  editing_scissors: 'defense',
  stand_in: 'defense',

  devils_deal: 'risk',
  race_against_time: 'risk',
  burning_ticket: 'risk',
  blood_contract: 'risk',

  golden_ticket: 'score',
  premiere: 'score',
  perfect_take: 'score',
  adrenaline: 'score',
  full_house: 'score',
  post_credits: 'score',
  sequel: 'score',
  hero_return: 'score',
  film_camera: 'score',
  oscar: 'score',
  word_of_mouth: 'score',

  directors_cut: 'time',
  large_cola: 'time',
  last_screening: 'time',
  perfect_script: 'time',
};

export function getItemTheme(item) {
  return themes[item.id] ?? 'neutral';
}
