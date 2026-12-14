import { describe, expect, it } from "vitest";

import {
  isEmptyPlaces,
  placeCovers,
  placesInWords,
  samePlaces,
  workspaceIdsOf,
} from "./projectPlaces";
import type { ProjectPlaces } from "./useProjectsStore";

const whole = { all: true, channelIds: [] };
const some = (...channelIds: string[]) => ({ all: false, channelIds });

describe("placeCovers", () => {
  it("covers every conversation of a whole workspace and the listed ones of another", () => {
    const places: ProjectPlaces = { w1: whole, w2: some("c1") };
    expect(placeCovers(places, "w1", "anything")).toBe(true);
    expect(placeCovers(places, "w2", "c1")).toBe(true);
    expect(placeCovers(places, "w2", "c2")).toBe(false);
    expect(placeCovers(places, "w3", "c1")).toBe(false);
    expect(placeCovers(places, "constructor", "c1")).toBe(false);
  });
});

describe("workspaceIdsOf and isEmptyPlaces", () => {
  it("leave out a workspace with nothing chosen", () => {
    expect(workspaceIdsOf({ w1: whole, w2: some(), w3: some("c") })).toEqual(["w1", "w3"]);
    expect(isEmptyPlaces({})).toBe(true);
    expect(isEmptyPlaces({ w2: some() })).toBe(true);
    expect(isEmptyPlaces({ w1: whole })).toBe(false);
  });
});

describe("samePlaces", () => {
  it("compares what is covered, in any order", () => {
    expect(samePlaces({ a: some("1", "2"), b: whole }, { b: whole, a: some("2", "1") })).toBe(true);
    expect(samePlaces({ a: some("1"), b: some() }, { a: some("1") })).toBe(true);
    expect(samePlaces({ a: some("1") }, { a: some("2") })).toBe(false);
    expect(samePlaces({ a: some("1") }, { a: whole })).toBe(false);
    expect(samePlaces({ a: whole }, { b: whole })).toBe(false);
  });
});

describe("placesInWords", () => {
  const labelOf = (id: string) => `<${id}>`;
  const inWords = (places: ProjectPlaces) => placesInWords(places, labelOf, (_, id) => id);

  it("names up to three places", () => {
    expect(inWords({ a: some("docs"), b: whole })).toBe("#docs in <a>, and all of <b>");
    expect(inWords({ a: some("docs", "dev") })).toBe("#docs and #dev in <a>");
    expect(inWords({ a: some("docs"), b: some("dev"), c: whole })).toBe(
      "#docs in <a>, #dev in <b>, and all of <c>",
    );
    expect(inWords({ b: whole })).toBe("All of <b>");
  });

  it("counts more than three", () => {
    expect(inWords({ a: some("1", "2"), b: some("3", "4") })).toBe("4 channels in 2 workspaces");
    expect(inWords({ a: some("1", "2", "3"), b: whole })).toBe("3 channels in <a>, and all of <b>");
    expect(inWords({ a: whole, b: whole, c: whole, d: whole })).toBe("All of 4 workspaces");
  });

  it("counts channels whose titles are not known", () => {
    expect(placesInWords({ a: some("1", "2"), b: some("3") }, labelOf, () => null)).toBe(
      "2 channels in <a>, and 1 channel in <b>",
    );
  });
});
