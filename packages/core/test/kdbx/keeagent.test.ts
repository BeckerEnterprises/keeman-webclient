import { describe, expect, it } from "vitest";
import {
  attachmentText,
  keeAgentAttachment,
  keeAgentSettings,
} from "../../src/kdbx/keeagent";

describe("KeeAgent settings", () => {
  it("names the key attachment and reads it back, also with odd names", () => {
    for (const name of ["id_ed25519", `a <b> & "c" 'd'`])
      expect(keeAgentAttachment(keeAgentSettings(name))).toBe(name);
  });

  it("reads UTF-16 in both byte orders and numeric entities", () => {
    const xml =
      "<EntrySettings><Location><SelectedType> attachment </SelectedType><AttachmentName>id&#95;rsa&#x21;</AttachmentName></Location></EntrySettings>";
    const le = new Uint8Array([0xff, 0xfe, ...Buffer.from(xml, "utf16le")]);
    const be = new Uint8Array([
      0xfe,
      0xff,
      ...Buffer.from(xml, "utf16le").swap16(),
    ]);
    expect(keeAgentAttachment(le)).toBe("id_rsa!");
    expect(keeAgentAttachment(be)).toBe("id_rsa!");
  });

  it("ignores other locations, empty names and unreadable text", () => {
    const file = new TextEncoder().encode(
      "<Location><SelectedType>file</SelectedType><AttachmentName>id</AttachmentName></Location>",
    );
    const empty = new TextEncoder().encode(
      "<Location><SelectedType>attachment</SelectedType><AttachmentName></AttachmentName></Location>",
    );
    expect(keeAgentAttachment(file)).toBeUndefined();
    expect(keeAgentAttachment(empty)).toBeUndefined();
    expect(keeAgentAttachment(new Uint8Array([0xc3, 0x28]))).toBeUndefined();
    expect(attachmentText(new Uint8Array([0xc3, 0x28]))).toBeUndefined();
  });
});
