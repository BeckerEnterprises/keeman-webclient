/** The list of one group: its sections and whether they and the order can change. */
export interface ListGroup {
  vaultId: string;
  groupId: string;
  sections: readonly { id: string; name: string }[];
  writable: boolean;
}
