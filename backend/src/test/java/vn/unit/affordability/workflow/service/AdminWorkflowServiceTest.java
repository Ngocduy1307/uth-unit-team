package vn.unit.affordability.workflow.service;

import io.camunda.client.CamundaClient;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.domain.PageImpl;
import org.springframework.data.domain.Pageable;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.workflow.dto.WorkflowEventsResponse;
import vn.unit.affordability.workflow.dto.WorkflowIncidentsResponse;
import vn.unit.affordability.workflow.dto.WorkflowInstancesResponse;

import java.time.OffsetDateTime;
import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class AdminWorkflowServiceTest {

    @Mock
    private DossierRepository dossierRepository;

    @Mock
    private AuditLogRepository auditLogRepository;

    @Mock
    private ObjectProvider<CamundaClient> camundaClientProvider;

    private AdminWorkflowService adminWorkflowService;

    @BeforeEach
    void setUp() {
        adminWorkflowService = new AdminWorkflowService(dossierRepository, auditLogRepository, camundaClientProvider);
    }

    @Test
    @DisplayName("Returns DB fallback workflow instances, incidents, and events when Camunda is absent")
    void shouldReturnDatabaseFallbackWorkflowData() {
        when(camundaClientProvider.getIfAvailable()).thenReturn(null);
        Dossier pendingNoKey = Dossier.builder()
                .id("dos-1")
                .applicationId("APP-001")
                .applicantName("Nguyen Van A")
                .status("PENDING_APPROVAL")
                .makerId("maker01")
                .submittedAt(OffsetDateTime.now())
                .build();
        when(dossierRepository.findAllByOrderByUpdatedAtDesc()).thenReturn(List.of(pendingNoKey));

        WorkflowInstancesResponse instances = adminWorkflowService.getWorkflowInstances(null);
        assertEquals("DATABASE_FALLBACK", instances.getSource());
        assertFalse(instances.isCamundaConnected());
        assertEquals(1, instances.getTotalInstances());
        assertEquals("CHECKER_REVIEW", instances.getInstances().get(0).getCurrentTask());

        WorkflowIncidentsResponse incidents = adminWorkflowService.getWorkflowIncidents();
        assertEquals("DATABASE_FALLBACK", incidents.getSource());
        assertEquals(1, incidents.getTotalIncidents());
        assertEquals("MISSING_ZEEBE_INSTANCE", incidents.getIncidents().get(0).getIncidentType());

        AuditLog log = AuditLog.builder()
                .id("log-1")
                .dossierId("dos-1")
                .action("SUBMIT")
                .actorId("maker01")
                .actorRole("MAKER")
                .createdAt(OffsetDateTime.now())
                .build();
        when(auditLogRepository.findAll(any(Pageable.class))).thenReturn(new PageImpl<>(List.of(log)));

        WorkflowEventsResponse events = adminWorkflowService.getWorkflowEvents(null, 50);
        assertEquals("DATABASE_FALLBACK", events.getSource());
        assertEquals(1, events.getTotalEvents());
        assertEquals("SUBMIT", events.getEvents().get(0).getAction());
    }
}
