package vn.unit.affordability.dossier.service;

import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.multipart.MultipartFile;
import vn.unit.affordability.dossier.dto.DossierDocumentResponse;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.model.DossierDocument;
import vn.unit.affordability.dossier.repository.DossierDocumentRepository;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.UUID;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class DossierDocumentService {

    private static final long MAX_FILE_SIZE_BYTES = 20L * 1024L * 1024L;
    private static final Set<String> ALLOWED_DOCUMENT_TYPES = Set.of(
            "BANK_STATEMENT",
            "PAYSLIP",
            "ID_CARD",
            "OTHER"
    );
    private static final Set<String> ALLOWED_EXTENSIONS = Set.of(
            "pdf",
            "png",
            "jpg",
            "jpeg",
            "xlsx",
            "csv"
    );

    private final DossierRepository dossierRepository;
    private final DossierDocumentRepository dossierDocumentRepository;
    private final AuditLogRepository auditLogRepository;

    @Value("${app.storage.documents-dir:./uploads/dossiers}")
    private String documentsDir;

    @Transactional
    public DossierDocumentResponse uploadDocument(
            String dossierId,
            MultipartFile file,
            String documentType,
            String actorId) {
        Dossier dossier = requireDossier(dossierId);
        requireEditableDossier(dossier);

        if (file == null || file.isEmpty()) {
            throw new BusinessValidationException("Uploaded file must not be empty");
        }
        if (file.getSize() > MAX_FILE_SIZE_BYTES) {
            throw new BusinessValidationException("File size exceeds maximum limit of 20MB");
        }

        String normalizedDocType = normalizeDocumentType(documentType);
        String safeFileName = sanitizeFileName(file.getOriginalFilename());
        validateExtension(safeFileName);

        String docId = UUID.randomUUID().toString();
        Path dossierDir = Path.of(documentsDir, dossierId).toAbsolutePath().normalize();
        Path targetPath = dossierDir.resolve(docId + "_" + safeFileName).normalize();
        if (!targetPath.startsWith(dossierDir)) {
            throw new BusinessValidationException("Invalid file storage path");
        }

        try {
            Files.createDirectories(dossierDir);
            try (InputStream inputStream = file.getInputStream()) {
                Files.copy(inputStream, targetPath, StandardCopyOption.REPLACE_EXISTING);
            }
        } catch (IOException ex) {
            throw new IllegalStateException("Failed to store uploaded file: " + ex.getMessage(), ex);
        }

        String contentType = file.getContentType() != null && !file.getContentType().isBlank()
                ? file.getContentType()
                : "application/octet-stream";

        DossierDocument entity = DossierDocument.builder()
                .id(docId)
                .dossierId(dossierId)
                .documentType(normalizedDocType)
                .fileName(safeFileName)
                .contentType(contentType)
                .fileSize(file.getSize())
                .storagePath(targetPath.toString())
                .uploadedBy(actorId)
                .build();

        DossierDocument saved = dossierDocumentRepository.save(entity);
        recordAudit(
                dossierId,
                saved.getId(),
                "UPLOAD",
                null,
                saved.getDocumentType() + ":" + saved.getFileName(),
                actorId,
                "Maker uploaded dossier document"
        );
        return toResponse(saved);
    }

    public List<DossierDocumentResponse> getDocuments(String dossierId) {
        requireDossier(dossierId);
        return dossierDocumentRepository.findByDossierIdOrderByUploadedAtDesc(dossierId)
                .stream()
                .map(this::toResponse)
                .toList();
    }

    @Transactional
    public void deleteDocument(String dossierId, String docId, String actorId) {
        Dossier dossier = requireDossier(dossierId);
        requireEditableDossier(dossier);

        DossierDocument document = dossierDocumentRepository.findByIdAndDossierId(docId, dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Document not found: " + docId));

        if (document.getStoragePath() != null && !document.getStoragePath().isBlank()) {
            try {
                Files.deleteIfExists(Path.of(document.getStoragePath()));
            } catch (IOException ignored) {
            }
        }

        dossierDocumentRepository.delete(document);
        recordAudit(
                dossierId,
                docId,
                "DELETE",
                document.getDocumentType() + ":" + document.getFileName(),
                null,
                actorId,
                "Maker deleted dossier document"
        );
    }

    private String normalizeDocumentType(String documentType) {
        String normalized = (documentType == null || documentType.isBlank())
                ? "OTHER"
                : documentType.trim().toUpperCase(Locale.ROOT);
        if (!ALLOWED_DOCUMENT_TYPES.contains(normalized)) {
            throw new BusinessValidationException("Unsupported documentType: " + documentType);
        }
        return normalized;
    }

    private String sanitizeFileName(String originalName) {
        if (originalName == null || originalName.isBlank()) {
            throw new BusinessValidationException("File name must not be blank");
        }
        String fileName = Path.of(originalName).getFileName().toString().trim();
        if (fileName.isBlank() || fileName.contains("..")) {
            throw new BusinessValidationException("Invalid file name: " + originalName);
        }
        return fileName.replaceAll("[\\r\\n]", "_");
    }

    private void validateExtension(String fileName) {
        int dotIndex = fileName.lastIndexOf('.');
        if (dotIndex < 0 || dotIndex == fileName.length() - 1) {
            throw new BusinessValidationException("File extension is required (PDF, PNG, JPG, JPEG, XLSX, CSV)");
        }
        String ext = fileName.substring(dotIndex + 1).toLowerCase(Locale.ROOT);
        if (!ALLOWED_EXTENSIONS.contains(ext)) {
            throw new BusinessValidationException(
                    "Unsupported file type: ." + ext + ". Allowed: PDF, PNG, JPG, JPEG, XLSX, CSV");
        }
    }

    private Dossier requireDossier(String dossierId) {
        return dossierRepository.findById(dossierId)
                .orElseThrow(() -> new ResourceNotFoundException("Dossier not found: " + dossierId));
    }

    private void requireEditableDossier(Dossier dossier) {
        if ("PENDING_APPROVAL".equalsIgnoreCase(dossier.getStatus())
                || "APPROVED".equalsIgnoreCase(dossier.getStatus())) {
            throw new BusinessValidationException("Dossier is locked while status is " + dossier.getStatus());
        }
    }

    private void recordAudit(
            String dossierId,
            String entityId,
            String action,
            String oldValue,
            String newValue,
            String actorId,
            String reason) {
        AuditLog log = AuditLog.builder()
                .id(UUID.randomUUID().toString())
                .dossierId(dossierId)
                .entityName("DOSSIER_DOCUMENT")
                .entityId(entityId)
                .action(action)
                .fieldName("dossier_documents")
                .oldValue(oldValue)
                .newValue(newValue)
                .actorId(actorId)
                .actorRole("MAKER")
                .reason(reason)
                .build();
        auditLogRepository.save(log);
    }

    private DossierDocumentResponse toResponse(DossierDocument entity) {
        return DossierDocumentResponse.builder()
                .id(entity.getId())
                .dossierId(entity.getDossierId())
                .documentType(entity.getDocumentType())
                .fileName(entity.getFileName())
                .contentType(entity.getContentType())
                .fileSize(entity.getFileSize())
                .storagePath(entity.getStoragePath())
                .uploadedBy(entity.getUploadedBy())
                .uploadedAt(entity.getUploadedAt())
                .build();
    }
}
