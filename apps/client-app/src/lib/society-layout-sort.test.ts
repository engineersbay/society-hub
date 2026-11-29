import { describe, expect, it } from "vitest";
import { compareFlatNumbers, compareLayoutFloors } from "./society-layout-sort";

describe("society layout sort", () => {
  it("orders floors high to low with unset last", () => {
    const floors: Array<number | "unset"> = [5, 13, "unset", 2, 21];
    expect([...floors].sort(compareLayoutFloors)).toEqual([
      21,
      13,
      5,
      2,
      "unset",
    ]);
  });

  it("orders flat numbers numerically", () => {
    const numbers = ["1308", "1301", "1305", "1302"];
    expect([...numbers].sort(compareFlatNumbers)).toEqual([
      "1301",
      "1302",
      "1305",
      "1308",
    ]);
  });
});
