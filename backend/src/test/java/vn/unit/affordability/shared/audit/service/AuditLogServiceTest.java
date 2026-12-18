package vn.unit.affordability.shared.audit.service;

import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import org.springframework.data.jpa.domain.Specification;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.dto.PagedAuditLogResponse;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.shared.exception.BusinessValidationException;

import java.time.OffsetDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AuditLogServiceTest {

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private DossierRepository dossierRepository;

    private AuditLogService auditLogService;

    @BeforeEach
    void setUp() {
        auditLogService = new AuditLogService(auditLogRepository, dossierRepository);
    }

    @Test
    @DisplayName("Queries paginated audit logs for privileged user with filters")
    @SuppressWarnings("unchecked")
    void shouldReturnPagedAuditLogsForPrivilegedUser() {
        AuditLog log = AuditLog.builder()
                .id("log-1")
                .dossierId("dos-1")
                .entityName("DOSSIER")
                .entityId("dos-1")
                .action("APPROVE")
                .actorId("checker01")
                .actorRole("CHECKER")
                .reason("OK")
                .createdAt(OffsetDateTime.now())
                .build();
        Page<AuditLog> pageResult = new PageImpl<>(List.of(log));
        when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class))).thenReturn(pageResult);

        PagedAuditLogResponse response = auditLogService.getAuditLogs(
                "dos-1",
                "approve",
                "checker01",
                "2026-12-01",
                "2026-12-31",
                0,
                20,
                "checker01",
                true
        );

        assertEquals(1, response.getContent().size());
        assertEquals("APPROVE", response.getContent().get(0).getAction());
        assertEquals(1L, response.getTotalElements());
        assertTrue(response.isLast());
    }

    @Test
    @DisplayName("Scopes non-privileged MAKER queries to owned dossiers")
    @SuppressWarnings("unchecked")
    void shouldScopeMakerAuditLogs() {
        when(dossierRepository.findByMakerId("maker01"))
                .thenReturn(List.of(Dossier.builder().id("dos-1").makerId("maker01").build()));
        when(auditLogRepository.findAll(any(Specification.class), any(Pageable.class)))
                .thenReturn(Page.empty());

        PagedAuditLogResponse response = auditLogService.getAuditLogs(
                null, null, null, null, null, 0, 10, "maker01", false
        );

        assertEquals(0, response.getTotalElements());
        verify(dossierRepository).findByMakerId("maker01");
    }

    @Test
    @DisplayName("Rejects invalid page, date format, or inverted date range")
    void shouldValidateFilterParameters() {
        assertThrows(BusinessValidationException.class, () ->
                auditLogService.getAuditLogs(null, null, null, null, null, -1, 20, "admin01", true));
        assertThrows(BusinessValidationException.class, () ->
                auditLogService.getAuditLogs(null, null, null, "not-a-date", null, 0, 20, "admin01", true));
        assertThrows(BusinessValidationException.class, () ->
                auditLogService.getAuditLogs(null, null, null, "2026-12-20", "2026-12-10", 0, 20, "admin01", true));
    }
}
