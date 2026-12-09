/**
 * What the terminal panel shows: one tab per SSH session. The sessions,
 * their terminals and passwords live in `terminals.ts`, outside Pinia.
 */
import type { HostKeyRequest, SshEnd, SshPhase } from "@keeman/core";
import { defineStore } from "pinia";

export interface TerminalTab {
  id: number;
  /** `user@host:port`. */
  title: string;
  vaultId: string;
  entryId: string;
  phase: SshPhase;
  end: SshEnd | undefined;
  /** Open question at the first connection. */
  hostKey: HostKeyRequest | undefined;
}

export const useTerminalsStore = defineStore("terminals", {
  state: () => ({
    tabs: [] as TerminalTab[],
    active: undefined as number | undefined,
    /** Only the tabs are shown; the sessions go on. */
    collapsed: false,
  }),
  getters: {
    current(state): TerminalTab | undefined {
      return state.tabs.find((tab) => tab.id === state.active);
    },
  },
  actions: {
    add(tab: TerminalTab): void {
      this.tabs.push(tab);
      this.select(tab.id);
    },
    select(id: number): void {
      this.active = id;
      this.collapsed = false;
    },
    update(id: number, change: Partial<TerminalTab>): void {
      const tab = this.tabs.find((t) => t.id === id);
      if (tab) Object.assign(tab, change);
    },
    remove(id: number): void {
      const index = this.tabs.findIndex((t) => t.id === id);
      if (index < 0) return;
      this.tabs.splice(index, 1);
      if (this.active === id)
        this.active = (this.tabs[index] ?? this.tabs[index - 1])?.id;
    },
    reset(): void {
      this.tabs = [];
      this.active = undefined;
      this.collapsed = false;
    },
  },
});
