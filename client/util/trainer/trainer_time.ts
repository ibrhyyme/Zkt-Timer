/** A trainer time in ms as the study screen writes it: 3.862, 1:03.862. */
export function formatTrainerTime(ms: number): string {
	if (ms <= 0) return '0.000';
	const minutes = Math.floor(ms / 60000);
	const seconds = Math.floor(ms / 1000) % 60;
	const millis = Math.floor(ms % 1000)
		.toString()
		.padStart(3, '0');
	return minutes > 0 ? `${minutes}:${seconds.toString().padStart(2, '0')}.${millis}` : `${seconds}.${millis}`;
}
