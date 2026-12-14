// The slideshow behind the full athan. iOS only, so Android does not carry them.
// Credits: assets/images/athan/CREDITS.md
export interface AthanPhoto {
  source: number;
  ratio: number; // width / height
  focusX: number; // part of the width to keep in view on a tall screen
  credit: string;
}

export const ATHAN_PHOTOS: AthanPhoto[] = [
  { source: require('../../assets/images/athan/makkah-sunset.jpg'), ratio: 1290 / 1612, focusX: 0.48, credit: 'Hushaan' },
  { source: require('../../assets/images/athan/madinah.jpg'), ratio: 1290 / 1806, focusX: 0.37, credit: 'Anca' },
  { source: require('../../assets/images/athan/jerusalem.jpg'), ratio: 1290 / 1935, focusX: 0.5, credit: 'Mor Shani' },
  { source: require('../../assets/images/athan/abu-dhabi.jpg'), ratio: 1290 / 1613, focusX: 0.5, credit: 'Daniel Olah' },
  { source: require('../../assets/images/athan/makkah-night.jpg'), ratio: 1290 / 2293, focusX: 0.5, credit: 'Izuddin Helmi Adnan' },
];
