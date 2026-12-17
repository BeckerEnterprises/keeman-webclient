/**
 * SSH keys in KDBX files as KeeAgent and KeePassXC keep them: the key
 * text as an attachment and the attachment `KeeAgent.settings` (XML) that
 * names it. Read with patterns, because the KDBX worker has no DOM.
 */

/** Name of the settings attachment. */
export const KEEAGENT_SETTINGS = "KeeAgent.settings";

function escapeXml(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

function unescapeXml(text: string): string {
  return text
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#([0-9]+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    )
    .replaceAll("&lt;", "<")
    .replaceAll("&gt;", ">")
    .replaceAll("&quot;", '"')
    .replaceAll("&apos;", "'")
    .replaceAll("&amp;", "&");
}

/**
 * Settings for a key in the attachment `name`: usable by the agent, not
 * added when the database opens, removed when it closes. UTF-8.
 */
export function keeAgentSettings(name: string): Uint8Array {
  const xml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<EntrySettings xmlns:xsd="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    "  <AllowUseOfSshKey>true</AllowUseOfSshKey>",
    "  <AddAtDatabaseOpen>false</AddAtDatabaseOpen>",
    "  <RemoveAtDatabaseClose>true</RemoveAtDatabaseClose>",
    "  <UseConfirmConstraintWhenAdding>false</UseConfirmConstraintWhenAdding>",
    "  <UseLifetimeConstraintWhenAdding>false</UseLifetimeConstraintWhenAdding>",
    "  <LifetimeConstraintDuration>600</LifetimeConstraintDuration>",
    "  <Location>",
    "    <SelectedType>attachment</SelectedType>",
    `    <AttachmentName>${escapeXml(name)}</AttachmentName>`,
    "    <SaveAttachmentToTempFile>false</SaveAttachmentToTempFile>",
    "    <FileName />",
    "  </Location>",
    "</EntrySettings>",
    "",
  ].join("\n");
  return new TextEncoder().encode(xml);
}

/** Text of an attachment: UTF-8, or UTF-16 with a byte order mark. */
export function attachmentText(bytes: Uint8Array): string | undefined {
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xfe)
      return new TextDecoder("utf-16le", { fatal: true }).decode(
        bytes.subarray(2),
      );
    if (bytes[0] === 0xfe && bytes[1] === 0xff)
      return new TextDecoder("utf-16be", { fatal: true }).decode(
        bytes.subarray(2),
      );
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return undefined;
  }
}

/**
 * The attachment that holds the key, if the settings place it in an
 * attachment (`SelectedType` `attachment` with an `AttachmentName`).
 */
export function keeAgentAttachment(settings: Uint8Array): string | undefined {
  const xml = attachmentText(settings);
  if (xml === undefined) return undefined;
  const location = /<Location>([\s\S]*?)<\/Location>/.exec(xml)?.[1];
  if (location === undefined) return undefined;
  const type = /<SelectedType>\s*([^<]*?)\s*<\/SelectedType>/.exec(
    location,
  )?.[1];
  const name = /<AttachmentName>([^<]*)<\/AttachmentName>/.exec(location)?.[1];
  if (type !== "attachment" || name === undefined) return undefined;
  const unescaped = unescapeXml(name);
  return unescaped === "" ? undefined : unescaped;
}
