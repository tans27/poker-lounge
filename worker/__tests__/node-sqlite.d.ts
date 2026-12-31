/** The worker is typed without Node; only the tests use this module. */
declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    exec(sql: string): void;
    prepare(sql: string): {
      all(...params: Array<string | number | null>): unknown[];
      run(...params: Array<string | number | null>): unknown;
    };
  }
}
