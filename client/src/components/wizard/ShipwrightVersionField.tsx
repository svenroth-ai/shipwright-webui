/*
 * Which Shipwright a project uses (FR-01.03): 1.0 is the plugin set, 2.0 the
 * `sw` command line. The warning covers a folder set to 2.0 without `sw.py`.
 */
import { SegmentedControl } from '../common/SegmentedControl';
import type { ShipwrightVersion } from '../../types';

const VERSIONS = [
  { value: '1.0', label: 'Shipwright 1.0', testId: 'project-settings-version-1' },
  { value: '2.0', label: 'Shipwright 2.0', testId: 'project-settings-version-2' },
] as const;

interface Props {
  value: ShipwrightVersion;
  onChange: (value: ShipwrightVersion) => void;
  /** Undefined while the folder has not been checked yet. */
  swEntryPresent: boolean | undefined;
}

export function ShipwrightVersionField({ value, onChange, swEntryPresent }: Props) {
  return (
    <div className="ps-field" data-testid="project-settings-version">
      <span className="ps-label">Shipwright version</span>
      <SegmentedControl<ShipwrightVersion> options={VERSIONS} value={value} onChange={onChange} label="Shipwright version" />
      {value === '2.0' && swEntryPresent === false && (
        <p className="ps-error" role="status" data-testid="project-settings-version-missing">
          This folder does not contain Shipwright 2.0: there is no <span className="font-mono">sw.py</span> in its
          root. Choose 1.0, or add Shipwright 2.0 to the project.
        </p>
      )}
    </div>
  );
}
