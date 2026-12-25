import { getHomeTileState } from '../shared/deviceFilter';
import { DeviceStatus, ScreenId } from '../shared/types';
import { TwrpTileButton } from '../components/TwrpTileButton';

interface HomeScreenProps {
  deviceStatus: DeviceStatus;
  onNavigate: (screen: ScreenId) => void;
}

const HOME_TILES: readonly {
  id: ScreenId;
  label: string;
  icon: string;
}[] = [
  { id: 'install', label: 'Install', icon: 'install_mobile' },
  { id: 'wipe', label: 'Wipe', icon: 'cleaning_services' },
  { id: 'flash', label: 'Flash', icon: 'bolt' },
  { id: 'device-info', label: 'Device Info', icon: 'perm_device_information' },
  { id: 'terminal', label: 'Terminal', icon: 'terminal' },
  { id: 'settings', label: 'Settings', icon: 'settings' },
  { id: 'ai-assistant', label: 'AI', icon: 'auto_awesome' },
  { id: 'reboot', label: 'Reboot', icon: 'restart_alt' },
];

export function HomeScreen({ deviceStatus, onNavigate }: HomeScreenProps) {
  return (
    <section
      aria-label="メインメニュー"
      className="h-full flex flex-col justify-center px-5 py-4 overflow-hidden"
    >
      <div className="grid grid-cols-2 grid-rows-4 gap-3.5 h-full max-h-[680px] min-w-0">
        {HOME_TILES.map((tile) => {
          const state = getHomeTileState(tile.id, deviceStatus.mode);
          return (
            <TwrpTileButton
              key={tile.id}
              icon={tile.icon}
              label={tile.label}
              title={state.hint ? `${tile.label}（${state.hint}）` : tile.label}
              variant={state.available ? 'default' : 'muted'}
              onClick={() => onNavigate(tile.id)}
              className="h-full"
            />
          );
        })}
      </div>
    </section>
  );
}
