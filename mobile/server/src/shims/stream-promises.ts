/** node:stream/promises for the phone: piping files (getting a Kimi's weights) runs on a computer, not in the phone's WebView. */
import { notOnPhone } from './host';
export async function pipeline(): Promise<never> { throw notOnPhone('Getting AI weights'); }
export default { pipeline };
