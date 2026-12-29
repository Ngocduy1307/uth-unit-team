
const SUPPORTED_FORMATS = ["pdf", "json", "csv"];


export async function exportDossierReport(dossierId, format) {
    const normalizedFormat = String(format || "").toLowerCase();

    if (!dossierId) {
        throw new Error("Missing dossier ID.");
    }
    if (!SUPPORTED_FORMATS.includes(normalizedFormat)) {
        throw new Error(`Unsupported export format: ${format}`);
    }



    throw new Error(
        `Export ${normalizedFormat.toUpperCase()} API is not available yet from Backend.`
    );
}

function triggerDownload(blob, filename) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
}