import { describe, expect, it } from "vitest";
import { siblingOrder } from "../../src/model/sort-key";
import {
  ancestors,
  buildTree,
  isWithin,
  subtree,
  type TreeEntryInput,
  type TreeGroupInput,
  type TreeInput,
} from "../../src/model/tree";

const order = siblingOrder(new Intl.Collator("en", { numeric: true }));

function g(
  id: string,
  parentId: string | null,
  extra: Partial<TreeGroupInput> = {},
): TreeGroupInput {
  return { id, parentId, sortKey: "", name: id, modified: undefined, ...extra };
}

function e(
  id: string,
  parentId: string,
  extra: Partial<TreeEntryInput> = {},
): TreeEntryInput {
  return { id, parentId, sortKey: "", title: id, ...extra };
}

function tree(
  groups: TreeGroupInput[],
  entries: TreeEntryInput[] = [],
  options: Partial<TreeInput> = {},
) {
  return buildTree({
    rootId: "root",
    binId: "bin",
    fallbackRootId: "vault",
    groups: new Map(groups.map((x) => [x.id, x])),
    entries: new Map(entries.map((x) => [x.id, x])),
    order,
    ...options,
  });
}

describe("tree", () => {
  it("builds root, bin, depth and trash", () => {
    const layout = tree(
      [
        g("root", null),
        g("bin", "root"),
        g("a", "root"),
        g("a1", "a"),
        g("t", "bin"),
      ],
      [e("x", "a1"), e("y", "t"), e("z", "bin")],
    );
    expect(layout.rootId).toBe("root");
    expect(layout.missingRoot).toBe(false);
    expect(layout.binId).toBe("bin");
    expect(layout.children.get("root")).toEqual(["a", "bin"]);
    expect(layout.depth.get("a1")).toBe(2);
    expect([...layout.inTrash].sort()).toEqual(["t", "y", "z"]);
    expect(layout.problems.size).toBe(0);
    expect(layout.entries.get("a1")).toEqual(["x"]);
    expect(ancestors(layout, "x")).toEqual(["root", "a", "a1"]);
    expect(isWithin(layout, "x", "a")).toBe(true);
    expect(isWithin(layout, "a", "a")).toBe(true);
    expect(isWithin(layout, "y", "a")).toBe(false);
    expect(subtree(layout, "a")).toEqual({
      groups: ["a", "a1"],
      entries: ["x"],
    });
  });

  it("ignores the root's own parent", () => {
    const layout = tree([g("root", "a"), g("a", "root")]);
    expect(layout.parent.get("a")).toBe("root");
    expect(layout.problems.size).toBe(0);
  });

  it("hangs orphans below the root", () => {
    const layout = tree(
      [g("root", null), g("a", "gone"), g("b", null), g("c", "x")],
      [e("x", "root"), e("y", "gone"), e("w", "x")],
    );
    expect(layout.children.get("root")).toEqual(["a", "b", "c"]);
    expect(layout.problems.get("a")).toBe("orphan");
    expect(layout.problems.get("b")).toBe("orphan");
    // An entry is no parent.
    expect(layout.problems.get("c")).toBe("orphan");
    expect(layout.problems.get("w")).toBe("orphan");
    expect(layout.problems.get("y")).toBe("orphan");
    expect(layout.problems.has("x")).toBe(false);
  });

  it("breaks cycles at the newest member, ties by ID", () => {
    const layout = tree([
      g("root", null),
      g("a", "b", { modified: "2026-10-23T08:00:00.000Z" }),
      g("b", "a", { modified: "2026-10-23T09:00:00.000Z" }),
      g("c", "a"),
      g("p", "r"),
      g("q", "p"),
      g("r", "q"),
      g("s", "s"),
    ]);
    expect(layout.problems.get("b")).toBe("cycle");
    expect(layout.parent.get("b")).toBe("root");
    expect(layout.parent.get("a")).toBe("b");
    expect(layout.parent.get("c")).toBe("a");
    expect(layout.problems.get("p")).toBe("cycle");
    expect(layout.parent.get("q")).toBe("p");
    expect(layout.problems.get("s")).toBe("cycle");
    expect(layout.depth.get("c")).toBe(3);
  });

  it("stands in for a missing root", () => {
    const layout = tree([g("a", "root"), g("b", null)], [e("x", "root")]);
    expect(layout.missingRoot).toBe(true);
    expect(layout.rootId).toBe("root");
    expect(layout.problems.has("a")).toBe(false);
    expect(layout.problems.get("b")).toBe("orphan");
    expect(layout.entries.get("root")).toEqual(["x"]);
    const noMeta = tree([g("a", "root")], [], { rootId: undefined });
    expect(noMeta.rootId).toBe("vault");
    expect(noMeta.problems.get("a")).toBe("orphan");
  });

  it("orders entries without a section first, then by section", () => {
    const layout = tree(
      [
        g("root", null),
        g("a", "root", { sections: ["s2", "s1"] }),
        g("b", "root"),
      ],
      [
        e("x1", "a", { section: "s1", sortKey: "a0" }),
        e("x2", "a", { section: "s2", sortKey: "a1" }),
        e("x3", "a", { sortKey: "a2" }),
        e("x4", "a", { section: "s2", sortKey: "a0" }),
        // A section the group does not have counts as none.
        e("x5", "a", { section: "gone", sortKey: "a3" }),
        e("x6", "b", { section: "s1" }),
      ],
    );
    expect(layout.entries.get("a")).toEqual(["x3", "x5", "x4", "x2", "x1"]);
    expect(layout.sections.get("a")).toEqual(["s2", "s1"]);
    expect(layout.sections.has("b")).toBe(false);
    expect(Object.fromEntries(layout.entrySection)).toEqual({
      x1: "s1",
      x2: "s2",
      x4: "s2",
    });
  });

  it("puts the recycle bin last among its siblings, whatever its key", () => {
    const layout = tree([
      g("root", null),
      g("bin", "root", { sortKey: "a0" }),
      g("b", "root", { sortKey: "a2" }),
      g("a", "root", { sortKey: "a1" }),
      g("c", "root"),
      g("sub", "a", { sortKey: "a1" }),
      g("sub0", "a", { sortKey: "a0" }),
    ]);
    expect(layout.children.get("root")).toEqual(["c", "a", "b", "bin"]);
    expect(layout.children.get("a")).toEqual(["sub0", "sub"]);
    // Without a bin, the same group sorts by its key.
    const plain = [
      g("root", null),
      g("bin", "root"),
      g("a", "root", { sortKey: "a1" }),
    ];
    expect(tree(plain).children.get("root")).toEqual(["a", "bin"]);
    expect(tree(plain, [], { binId: null }).children.get("root")).toEqual([
      "bin",
      "a",
    ]);
  });

  it("has no bin when it is the root or missing", () => {
    expect(
      tree([g("root", null)], [], { binId: "root" }).binId,
    ).toBeUndefined();
    expect(tree([g("root", null)]).binId).toBeUndefined();
    expect(tree([g("root", null)], [], { binId: null }).binId).toBeUndefined();
  });
});
