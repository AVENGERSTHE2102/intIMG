import fs from 'fs';
const KIE_API_KEY = process.env.VITE_KIE_API_KEY || '8b573647c3ba6eb64dd9e96e1cf55ce7';

async function testBase64Upload() {
    const base64Pixel = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    const urlParams = [
        `data:image/png;base64,${base64Pixel}`,
        base64Pixel
    ];

    for (const imgUrl of urlParams) {
        console.log(`Testing image format: ${imgUrl.substring(0, 30)}...`);
        try {
            const response = await fetch("https://api.kie.ai/api/v1/jobs/createTask", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${KIE_API_KEY}`
                },
                body: JSON.stringify({
                    model: "nano-banana-pro",
                    input: {
                        prompt: "A beautiful pixel",
                        aspect_ratio: "1:1",
                        resolution: "1K",
                        output_format: "png",
                        image_input: [imgUrl]
                    }
                })
            });
            const data = await response.json();
            console.log(data);
        } catch (e) {
            console.error(e);
        }
    }
}

testBase64Upload();
