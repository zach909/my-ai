export interface CataloguePlugin {
  id: string;
  what: string;
  /** How it is turned off or replaced while the app runs. */
  off?: string;
  files: string[];
}
export declare const CATALOGUE: CataloguePlugin[];
export declare function covers(entry: string, file: string): boolean;
export declare function ownersOf(file: string): CataloguePlugin[];
