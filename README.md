# FaceMute

FaceMute hides X posts or covers matching media when a muted face appears in an attached photo, quoted photo, video preview, or playing video. Clavicular and Theo (t3.gg) are preloaded. Face matching runs locally in the browser.

## Install in Brave

Download the FaceMute ZIP from [GitHub Releases](https://github.com/0xdef1cafe/facemute/releases) and unzip it. Open `brave://extensions` (or `chrome://extensions` in Chrome), enable **Developer mode**, choose **Load unpacked**, and select the extracted folder containing `manifest.json`. Refresh any open X tabs.

To build from source, run `npm ci` and `npm run build`. Load either the project folder or its self-contained `dist/` folder. After rebuilding, select **Reload** on the FaceMute extension card and refresh X.

## Settings

Click **FaceMute** in the toolbar and select **Open settings**. Use **Show face** and **Hide face** to open or close a reference preview. The preview has no effect on timeline filtering. If you enrolled someone before previews were available, add another photo to create their preview.

Add a name and a clear photo with one face. Choose a file, drop it on the photo field, or paste a direct HTTPS image URL. Brave may ask to allow access to that image’s site. Click **Add photo** beside an existing person in settings to add another reference.

Under **Timeline display**, choose **Hide the post** or **Cover matching media**. Cover mode keeps the post and replaces each matching image or preview with “This contains a muted face.” Use **Show media** to reveal it in that post. The selected mode applies to all muted faces.

## Media coverage

FaceMute scans images and thumbnails served by X’s image CDN. It also samples frames from visible X videos and pauses playback on a match. Brief appearances can be missed or visible until the next check. Some streams prevent browsers from reading their frames. Turn off **Check playing videos** in settings to filter thumbnails and images only. Small, obscured, and profile-angle faces can be missed, and similar-looking faces can occasionally match. Enrollment saves a numerical descriptor and a small face crop on this device. The full photo is discarded after enrollment. FaceMute requests images without cookies and matches them locally.

The default Clavicular entry uses two Taryn Segal portraits, a publicly published mirror selfie, and one reference sampled from the linked X clip. [First Wikimedia portrait](https://commons.wikimedia.org/wiki/File:Peters,_Braden_Eric_(1_out_of_2).jpg) · [Second Wikimedia portrait](https://commons.wikimedia.org/wiki/File:Peters,_Braden_Eric_(2_out_of_2).jpg) · [ABC News photo credit](https://www.abc.net.au/news/influencer-clavicular-charged-with-rape-and-drugging-woman/107183740) · [X clip](https://x.com/bourglor/status/2128486615701946439)

Theo’s seven reference descriptors come from public thumbnails and video stills across six uploads on his official channel. [Theo’s YouTube channel](https://www.youtube.com/@theo) · [I moved off of Next.js](https://www.youtube.com/watch?v=Sc5ca-VJdxY) · [Your prompts should feel delusional](https://www.youtube.com/watch?v=DkNUoPbqdQ4) · [Astra 6.2 Is Unusable](https://www.youtube.com/watch?v=9KvI-zg4mfo) · [If you like Open Models, I’m sorry](https://www.youtube.com/watch?v=B2rFx4Fy1us) · [It’s finally here](https://www.youtube.com/watch?v=hDn8-fK3XaU) · [I think I’m addicted to Neon](https://www.youtube.com/watch?v=fpjDwg-1ATA)

X-Posed informed the handling of X’s virtualized rows. [X-Posed source](https://github.com/xaitax/x-account-location-device)
