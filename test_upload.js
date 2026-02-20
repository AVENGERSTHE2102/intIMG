import fs from 'fs';

async function testUpload() {
    const base64Pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const buffer = Buffer.from(base64Pixel, 'base64');
    const blob = new Blob([buffer], { type: 'image/png' });
    const formData = new FormData();
    formData.append('file', blob, 'pixel.png');

    try {
        const res = await fetch('https://tmpfiles.org/api/v1/upload', {
            method: 'POST',
            body: formData
        });
        const data = await res.json();
        console.log(data);
        // Transform simple URL to direct download URL
        if (data?.data?.url) {
            const urlStr = data.data.url;
            const downloadUrl = urlStr.replace('tmpfiles.org/', 'tmpfiles.org/dl/');
            console.log("Direct URL:", downloadUrl);
        }
    } catch (e) {
        console.error(e);
    }
}

testUpload();
