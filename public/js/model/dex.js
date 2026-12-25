// Port von DEx.py: Jahreskennzahlen als formatierte Strings (wie pint "{:.0f~}" / "{:.1f~}").
const ENERGY = {
  PV_AC_Year: 'PV_AC [kWh]', PV_clip_Year: 'PV_clip [kWh]', W_total_Year: 'W_total [kWh]', W_H25_Year: 'W_H25 [kWh]', W_EV_Year: 'W_EV [kWh]', W_EV_solar_Year: 'W_EV_solar [kWh]', E_EV_ext_Year: 'E_EV_ext [kWh]', W_unmet_Year: 'W_unmet [kWh]',
  W_HP_heating_Year: 'W_heat_HP [kWh]', W_HP_cooling_Year: 'W_cool [kWh]', PV_used_Year: 'PV_used [kWh]',
  PV_to_load_Year: 'PV_to_load [kWh]', PV_to_storage_Year: 'PV_to_storage [kWh]', PV_to_grid_Year: 'PV_to_grid [kWh]',
  PV_unused_Year: 'PV_unused [kWh]', Storage_to_load_Year: 'Storage_to_load [kWh]', Grid_to_load_Year: 'Grid_to_load [kWh]',
  Grid_import_before_A_Year: 'Grid_import_before_A [kWh]', Grid_import_before_B_Year: 'Grid_import_before_B [kWh]',
  Grid_import_after_Year: 'Grid_import_after [kWh]', Grid_export_after_Year: 'Grid_export_after [kWh]',
  Grid_import_saved_A_Year: 'Grid_import_saved_A [kWh]', Grid_import_saved_B_Year: 'Grid_import_saved_B [kWh]',
};
const PERCENT = { Autarky: 'Autarky [%]', 'Self Consumption Rate': 'SCR [%]' };

const fixed = (v, d) => (Number.isNaN(v) ? 'nan' : !Number.isFinite(v) ? (v > 0 ? 'inf' : '-inf') : v.toFixed(d));

export function exportDex(yearlyRow) {
  const out = {};
  for (const [k, c] of Object.entries(ENERGY)) out[k] = `${fixed(yearlyRow[c], 0)} kWh`;
  for (const [k, c] of Object.entries(PERCENT)) out[k] = `${fixed(yearlyRow[c], 1)} %`;
  return out;
}
