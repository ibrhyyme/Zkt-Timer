/** @jest-environment node */
// Store versions built before the MediaSaver plugin still get this code over the air: saving a
// video there must fall back to the share sheet, never fail or hang.
const mockSaver = {isAvailable: jest.fn(), saveVideo: jest.fn()};
const mockCap = {platform: 'android', hasPlugin: true};
const mockShareImage = jest.fn(async () => 'shared');

jest.mock('@capacitor/core', () => ({
	Capacitor: {getPlatform: () => mockCap.platform, isPluginAvailable: () => mockCap.hasPlugin},
	registerPlugin: () => mockSaver,
}));
jest.mock('@capacitor/filesystem', () => ({
	Directory: {Cache: 'CACHE'},
	Filesystem: {writeFile: jest.fn(async () => ({uri: 'file:///cache/v.mp4'})), deleteFile: jest.fn(async () => {})},
}));
jest.mock('../platform', () => ({isNative: () => true}));
jest.mock('../save-file', () => ({
	saveFile: jest.fn(),
	canShareImage: () => true,
	blobToBase64: async () => 'AAAA',
	shareImage: (...args: any[]) => (mockShareImage as any)(...args),
}));

import {saveVideoToGallery} from '../media-saver';

const blob = new Blob(['x'], {type: 'video/mp4'});

beforeEach(() => {
	jest.clearAllMocks();
	mockCap.platform = 'android';
	mockCap.hasPlugin = true;
	mockSaver.isAvailable.mockResolvedValue({available: true});
	mockSaver.saveVideo.mockResolvedValue({saved: true});
});

test('saves to the gallery when the binary has the plugin', async () => {
	expect(await saveVideoToGallery(blob, 'v.mp4')).toBe('saved');
	expect(mockSaver.saveVideo).toHaveBeenCalledWith({path: 'file:///cache/v.mp4', name: 'v.mp4'});
	expect(mockShareImage).not.toHaveBeenCalled();
});

test('Android without the plugin shares without calling it', async () => {
	mockCap.hasPlugin = false;
	expect(await saveVideoToGallery(blob, 'v.mp4')).toBe('shared');
	expect(mockSaver.isAvailable).not.toHaveBeenCalled();
});

test('iOS without the plugin shares, whether the call rejects or never settles', async () => {
	mockCap.platform = 'ios';
	mockCap.hasPlugin = false;
	mockSaver.isAvailable.mockRejectedValueOnce(new Error('not implemented'));
	expect(await saveVideoToGallery(blob, 'v.mp4')).toBe('shared');
	mockSaver.isAvailable.mockReturnValueOnce(new Promise(() => {}));
	expect(await saveVideoToGallery(blob, 'v.mp4')).toBe('shared');
	expect(mockSaver.saveVideo).not.toHaveBeenCalled();
});

test('a refused photo permission is told apart from a failure', async () => {
	mockSaver.saveVideo.mockRejectedValueOnce(Object.assign(new Error('no'), {code: 'denied'}));
	expect(await saveVideoToGallery(blob, 'v.mp4')).toBe('denied');
	expect(mockShareImage).not.toHaveBeenCalled();
});
