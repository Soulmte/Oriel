import type { DriveDto, PortableDeviceDto } from "@oriel/shared";
import { api, errorMessage } from "../../lib/api";
import type { SliceContext } from "../types";

export interface DrivesSlice {
  drives: DriveDto[];
  /** Phones and cameras currently attached over MTP. */
  devices: PortableDeviceDto[];
  /** `force` bypasses the server cache; used by the hot-plug poll. */
  loadDrives: (force?: boolean) => Promise<void>;
  /** Ejects removable media; fails while another program holds the volume. */
  ejectDrive: (path: string) => Promise<void>;
  /** Drops a mapped network drive letter. */
  disconnectDrive: (local: string) => Promise<void>;
  /** Hands a portable device over to Explorer (MTP is shell-owned). */
  openDeviceLocation: () => Promise<void>;
}

export function createDrivesSlice({ set, get }: SliceContext): DrivesSlice {
  /** Drops out-of-order drive refreshes (a dead device can answer slowly). */
  let drivesSeq = 0;

  return {
    drives: [],

    devices: [],

    async loadDrives(force = false) {
      const seq = (drivesSeq += 1);
      const [drives, devices] = await Promise.allSettled([
        api.drives(force),
        api.devices(),
      ]);
      // A slower older request must not overwrite a newer answer (the removed
      // USB drive would come back for one poll).
      if (seq !== drivesSeq) return;
      // A refresh failure keeps the list we already have.
      set({
        ...(drives.status === "fulfilled" ? { drives: drives.value } : {}),
        ...(devices.status === "fulfilled" ? { devices: devices.value } : {}),
      });
    },

    async ejectDrive(path) {
      try {
        await api.ejectDrive(path);
        get().notify(`已弹出 ${path.replace(/\\$/, "")}`);
      } catch (error) {
        get().notify(errorMessage(error));
      } finally {
        await get().loadDrives();
      }
    },

    async disconnectDrive(local) {
      try {
        await api.networkDisconnect(local);
        get().notify(`已断开 ${local.replace(/:$/, "")}`);
      } catch (error) {
        get().notify(errorMessage(error));
      } finally {
        await get().loadDrives();
      }
    },

    async openDeviceLocation() {
      try {
        await api.openDeviceLocation();
      } catch (error) {
        get().notify(errorMessage(error));
      }
    },
  };
}
