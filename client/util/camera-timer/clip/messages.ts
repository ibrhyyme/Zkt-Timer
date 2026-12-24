import type { WireDecoderConfig } from '../phone/wire';

/**
 * permission: the browser no longer lets the page write to the folder. missing: the folder is
 * gone. disk_full: the browser said the disk is full. write: any other failed write. encoder:
 * the computer's camera could not be encoded. stopped: the recorder broke several times in a row
 * and gave up.
 */
export type ClipError = 'permission' | 'missing' | 'disk_full' | 'write' | 'encoder' | 'stopped';

/** Page to worker (worker-entry.ts). Times are ms unless the name says otherwise. */
export type ClipMessage =
	| { type: 'folder'; dir: FileSystemDirectoryHandle }
	/** The computer's camera, read off its track; encoded here until captureStop. */
	| { type: 'capture'; readable: ReadableStream; fps: number }
	| { type: 'captureStop' }
	| { type: 'config'; config: WireDecoderConfig }
	| { type: 'packet'; seq: number; key: boolean; tsUs: number; data: Uint8Array }
	/** The phone link was dropped: the frames that follow belong to another stream. */
	| { type: 'reset' }
	/**
	 * A solve began. The first frame is found by its number (phone) or by the wall clock
	 * (computer), then leadMs back from there.
	 */
	| { type: 'start'; id: number; seq: number | null; epoch: number; leadMs: number; rotation: number }
	| { type: 'end'; id: number }
	| { type: 'save'; id: number; day: string; name: string }
	| { type: 'discard'; id: number }
	/** Finish what is saved, then stop the worker. */
	| { type: 'close' };

/** Worker to page. */
export type ClipReply = { type: 'saved'; id: number; name: string } | { type: 'failed'; id: number | null; error: ClipError };
