package vn.unit.affordability.dossier.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.junit.jupiter.api.io.TempDir;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.test.util.ReflectionTestUtils;
import vn.unit.affordability.dossier.dto.DossierDocumentResponse;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.model.DossierDocument;
import vn.unit.affordability.dossier.model.EvidenceRecord;
import vn.unit.affordability.dossier.repository.DossierDocumentRepository;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.dossier.repository.EvidenceRecordRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;
import vn.unit.affordability.shared.exception.ResourceConflictException;
import vn.unit.affordability.shared.exception.ResourceNotFoundException;

import java.nio.file.Files;
import java.nio.file.Path;
import java.util.List;
import java.util.Optional;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertNotNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DossierDocumentServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private DossierDocumentRepository dossierDocumentRepository;

    @Mock
    private EvidenceRecordRepository evidenceRecordRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @TempDir
    Path tempDir;

    private DossierDocumentService service;

    @BeforeEach
    void setUp() {
        service = new DossierDocumentService(
                dossierRepository,
                dossierDocumentRepository,
                evidenceRecordRepository,
                auditLogRepository
        );
        ReflectionTestUtils.setField(service, "documentsDir", tempDir.toString());
    }

    @Test
    @DisplayName("Uploads valid PDF document, auto-creates Evidence, stores file, and writes audit log")
    void shouldUploadValidDocument() {
        Dossier dossier = Dossier.builder().id("dos-1").status("DRAFT").build();
        when(dossierRepository.findById("dos-1")).thenReturn(Optional.of(dossier));
        when(evidenceRecordRepository.findByDossierIdAndFileTypeOrderByVersionDesc("dos-1", "BANK_STATEMENT"))
                .thenReturn(List.of());
        when(evidenceRecordRepository.save(any(EvidenceRecord.class))).thenAnswer(inv -> inv.getArgument(0));
        when(dossierDocumentRepository.save(any(DossierDocument.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        MockMultipartFile file = new MockMultipartFile(
                "file",
                "bank_statement.pdf",
                "application/pdf",
                "PDF-CONTENT".getBytes()
        );

        DossierDocumentResponse res = service.uploadDocument("dos-1", file, "BANK_STATEMENT", "maker01");

        assertNotNull(res.getId());
        assertNotNull(res.getEvidenceId());
        assertEquals("RECEIVED", res.getVerificationStatus());
        assertEquals("PENDING", res.getOcrStatus());
        assertEquals("dos-1", res.getDossierId());
        assertEquals("BANK_STATEMENT", res.getDocumentType());
        assertEquals("bank_statement.pdf", res.getFileName());
        assertTrue(Files.exists(Path.of(res.getStoragePath())));
        verify(evidenceRecordRepository).save(any(EvidenceRecord.class));
        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Rejects empty file, unsafe extension, invalid documentType, and locked dossier")
    void shouldValidateUploadInputsAndLock() {
        Dossier dossier = Dossier.builder().id("dos-2").status("DRAFT").build();
        when(dossierRepository.findById("dos-2")).thenReturn(Optional.of(dossier));

        MockMultipartFile emptyFile = new MockMultipartFile("file", "empty.pdf", "application/pdf", new byte[0]);
        assertThrows(BusinessValidationException.class,
                () -> service.uploadDocument("dos-2", emptyFile, "BANK_STATEMENT", "maker01"));

        MockMultipartFile exeFile = new MockMultipartFile("file", "malware.exe", "application/octet-stream", "MZ".getBytes());
        assertThrows(BusinessValidationException.class,
                () -> service.uploadDocument("dos-2", exeFile, "OTHER", "maker01"));

        MockMultipartFile pdfFile = new MockMultipartFile("file", "ok.pdf", "application/pdf", "OK".getBytes());
        assertThrows(BusinessValidationException.class,
                () -> service.uploadDocument("dos-2", pdfFile, "UNKNOWN_TYPE", "maker01"));

        dossier.setStatus("PENDING_APPROVAL");
        assertThrows(BusinessValidationException.class,
                () -> service.uploadDocument("dos-2", pdfFile, "BANK_STATEMENT", "maker01"));
    }

    @Test
    @DisplayName("Lists documents including empty list and throws 404 when dossier missing")
    void shouldListDocumentsAndThrow404ForMissingDossier() {
        Dossier dossier = Dossier.builder().id("dos-3").status("DRAFT").build();
        when(dossierRepository.findById("dos-3")).thenReturn(Optional.of(dossier));
        when(dossierDocumentRepository.findByDossierIdAndStatusNotOrderByUploadedAtDesc("dos-3", "DELETED"))
                .thenReturn(List.of());

        assertTrue(service.getDocuments("dos-3").isEmpty());

        when(dossierRepository.findById("missing")).thenReturn(Optional.empty());
        assertThrows(ResourceNotFoundException.class, () -> service.getDocuments("missing"));
    }

    @Test
    @DisplayName("Soft-deletes document while keeping physical file immutable when dossier is editable")
    void shouldSoftDeleteDocumentWhenEditable() throws Exception {
        Dossier dossier = Dossier.builder().id("dos-4").status("REJECTED").build();
        Path stored = tempDir.resolve("dos-4_file.png");
        Files.writeString(stored, "PNG");

        DossierDocument doc = DossierDocument.builder()
                .id("doc-1")
                .dossierId("dos-4")
                .documentType("ID_CARD")
                .fileName("cccd.png")
                .storagePath(stored.toString())
                .status("ACTIVE")
                .build();

        when(dossierRepository.findById("dos-4")).thenReturn(Optional.of(dossier));
        when(dossierDocumentRepository.findByIdAndDossierIdAndStatusNot("doc-1", "dos-4", "DELETED"))
                .thenReturn(Optional.of(doc));
        when(dossierDocumentRepository.save(any(DossierDocument.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        service.deleteDocument("dos-4", "doc-1", "maker01");

        assertTrue(Files.exists(stored));
        assertEquals("DELETED", doc.getStatus());
        verify(dossierDocumentRepository).save(doc);
        verify(auditLogRepository).save(any(AuditLog.class));
    }

    @Test
    @DisplayName("Rejects duplicate SHA-256 file upload and marks previous evidence SUPERSEDED on new version")
    void shouldRejectDuplicateHashAndMarkPreviousSuperseded() {
        Dossier dossier = Dossier.builder().id("dos-5").status("DRAFT").build();
        when(dossierRepository.findById("dos-5")).thenReturn(Optional.of(dossier));

        MockMultipartFile dupFile = new MockMultipartFile(
                "file", "dup.pdf", "application/pdf", "SAME-BYTES".getBytes());
        when(evidenceRecordRepository.findByDossierIdAndFileHash(eq("dos-5"), any()))
                .thenReturn(Optional.of(EvidenceRecord.builder().id("ev-old").build()));

        assertThrows(ResourceConflictException.class,
                () -> service.uploadDocument("dos-5", dupFile, "BANK_STATEMENT", "maker01"));

        EvidenceRecord previous = EvidenceRecord.builder()
                .id("ev-1")
                .dossierId("dos-5")
                .fileType("BANK_STATEMENT")
                .status("RECEIVED")
                .version(1)
                .isLatest(true)
                .build();
        when(evidenceRecordRepository.findByDossierIdAndFileHash(eq("dos-5"), any()))
                .thenReturn(Optional.empty());
        when(evidenceRecordRepository.findByDossierIdAndFileTypeOrderByVersionDesc("dos-5", "BANK_STATEMENT"))
                .thenReturn(List.of(previous));
        when(evidenceRecordRepository.save(any(EvidenceRecord.class))).thenAnswer(inv -> inv.getArgument(0));
        when(dossierDocumentRepository.save(any(DossierDocument.class))).thenAnswer(inv -> inv.getArgument(0));
        when(auditLogRepository.save(any(AuditLog.class))).thenAnswer(inv -> inv.getArgument(0));

        service.uploadDocument("dos-5", dupFile, "BANK_STATEMENT", "maker01");

        assertFalse(previous.getIsLatest());
        assertEquals("SUPERSEDED", previous.getStatus());
    }
}
