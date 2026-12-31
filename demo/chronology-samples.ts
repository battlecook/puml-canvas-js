export interface ChronologySample {
  readonly title: string;
  readonly source: string;
}

export const SAMPLES_CHRONOLOGY_LIST: ReadonlyArray<ChronologySample> = [
  {
    title: '1. Seconds',
    source: `@startchronology
[Request] happens on 2020-02-13 10:11:12
[Response] happens on 2020-02-13 10:11:22
@endchronology`,
  },
  {
    title: '2. Days',
    source: `@startchronology
title Release
[Freeze] happens on 2024-03-01
[Beta] happens on 2024-03-11
[Final] happens on 2024-04-02
[Final] is colored in green
@endchronology`,
  },
];
