import React from 'react';
import { MapPin } from 'lucide-react';
import { OTHER_AREA_VALUE, getAreasForCity } from '../data/pakistanAreas';
import { PAKISTAN_CITIES } from '../lib/commerce';

interface StructuredAddressFieldProps {
  city: string;
  onCityChange: (city: string) => void;
  area: string;
  onAreaChange: (area: string) => void;
  customArea: string;
  onCustomAreaChange: (customArea: string) => void;
  fullAddress: string;
  onFullAddressChange: (fullAddress: string) => void;
  landmark?: string;
  onLandmarkChange?: (landmark: string) => void;
  compact?: boolean;
  required?: boolean;
}

export const StructuredAddressField: React.FC<StructuredAddressFieldProps> = ({
  city,
  onCityChange,
  area,
  onAreaChange,
  customArea,
  onCustomAreaChange,
  fullAddress,
  onFullAddressChange,
  landmark,
  onLandmarkChange,
  compact = false,
  required = true,
}) => {
  const areas = getAreasForCity(city);
  const selectedArea = areas.includes(area) ? area : areas[0] || OTHER_AREA_VALUE;
  const isOther = selectedArea === OTHER_AREA_VALUE;

  const handleCitySelect = (nextCity: string) => {
    onCityChange(nextCity);
    const nextAreas = getAreasForCity(nextCity);
    onAreaChange(nextAreas[0] || OTHER_AREA_VALUE);
    onCustomAreaChange('');
  };

  const labelClass = compact
    ? 'block text-[11px] font-bold text-slate-700 mb-1'
    : 'block text-xs font-semibold text-slate-700 mb-1';
  const controlClass = compact
    ? 'w-full h-9 px-3 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#F85606]'
    : 'w-full h-10 px-3 rounded-lg border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#F85606]';

  return (
    <div className={compact ? 'space-y-2.5' : 'space-y-3.5'}>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        <div>
          <label className={labelClass}>
            <span className="inline-flex items-center gap-1">
              <MapPin className="h-3 w-3 text-[#F85606]" />
              City {required && '*'}
            </span>
          </label>
          <select
            required={required}
            value={city}
            onChange={(e) => handleCitySelect(e.target.value)}
            className={controlClass}
          >
            {PAKISTAN_CITIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className={labelClass}>Area / Sector {required && '*'}</label>
          <select
            required={required}
            value={selectedArea}
            onChange={(e) => {
              onAreaChange(e.target.value);
              if (e.target.value !== OTHER_AREA_VALUE) onCustomAreaChange('');
            }}
            className={controlClass}
          >
            {areas.map((a) => (
              <option key={a} value={a}>
                {a === OTHER_AREA_VALUE ? 'Other (Enter manually)' : a}
              </option>
            ))}
          </select>
        </div>
      </div>

      {isOther && (
        <div>
          <label className={labelClass}>Your Area / Colony / Village Name {required && '*'}</label>
          <input
            required={required}
            value={customArea}
            onChange={(e) => onCustomAreaChange(e.target.value)}
            placeholder={`Enter your area in ${city}`}
            className={controlClass}
          />
        </div>
      )}

      <div>
        <label className={labelClass}>Full Address (House #, Street #, Block / Floor) {required && '*'}</label>
        <textarea
          required={required}
          rows={compact ? 2 : 2}
          value={fullAddress}
          onChange={(e) => onFullAddressChange(e.target.value)}
          placeholder="e.g. House 14-B, Street 6, near Main Market"
          className={
            compact
              ? 'w-full p-2.5 rounded-lg border border-[#E2E8F0] bg-white text-xs text-[#0F172A] focus:outline-none focus:border-[#F85606]'
              : 'w-full p-3 rounded-lg border border-[#E2E8F0] bg-white text-sm text-[#0F172A] focus:outline-none focus:border-[#F85606]'
          }
        />
      </div>

      {onLandmarkChange !== undefined && (
        <div>
          <label className={labelClass}>Nearest Landmark (Optional)</label>
          <input
            value={landmark || ''}
            onChange={(e) => onLandmarkChange(e.target.value)}
            placeholder="Near Masjid, School, Plaza, or Chowk"
            className={controlClass}
          />
        </div>
      )}
    </div>
  );
};
