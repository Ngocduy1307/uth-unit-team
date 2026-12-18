package vn.unit.affordability.workflow.service;

import io.camunda.client.CamundaClient;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import vn.unit.affordability.dossier.model.Dossier;
import vn.unit.affordability.dossier.repository.DossierRepository;
import vn.unit.affordability.shared.audit.model.AuditLog;
import vn.unit.affordability.shared.audit.repository.AuditLogRepository;
import vn.unit.affordability.workflow.dto.WorkflowEventItemResponse;
import vn.unit.affordability.workflow.dto.WorkflowEventsResponse;
import vn.unit.affordability.workflow.dto.WorkflowIncidentItemResponse;
import vn.unit.affordability.workflow.dto.WorkflowIncidentsResponse;
import vn.unit.affordability.workflow.dto.WorkflowInstanceItemResponse;
import vn.unit.affordability.workflow.dto.WorkflowInstancesResponse;

import java.util.List;
import java.util.Locale;

@Service
@RequiredArgsConstructor
@Transactional(readOnly = true)
public class AdminWorkflowService {

    private static final String SOURCE_DATABASE_FALLBACK = "DATABASE_FALLBACK";
    private static final int MAX_EVENTS_LIMIT = 200;

    private final DossierRepository dossierRepository;
    private final AuditLogRepository auditLogRepository;
    private final ObjectProvider<CamundaClient> camundaClientProvider;

    public WorkflowInstancesResponse getWorkflowInstances(String status) {
        String normalizedStatus = status != null && !status.isBlank()
                ? status.trim().toUpperCase(Locale.ROOT)
                : null;
        List<Dossier> dossiers = normalizedStatus != null
                ? dossierRepository.findByStatusOrderByUpdatedAtDesc(normalizedStatus)
                : dossierRepository.findAllByOrderByUpdatedAtDesc();

        List<WorkflowInstanceItemResponse> instances = dossiers.stream()
                .map(this::toInstanceItem)
                .toList();

        return WorkflowInstancesResponse.builder()
                .source(SOURCE_DATABASE_FALLBACK)
                .camundaConnected(isCamundaConnected())
                .totalInstances(instances.size())
                .instances(instances)
                .build();
    }

    public WorkflowIncidentsResponse getWorkflowIncidents() {
        List<Dossier> dossiers = dossierRepository.findAllByOrderByUpdatedAtDesc();
        List<WorkflowIncidentItemResponse> incidents = dossiers.stream()
                .filter(d -> "PENDING_APPROVAL".equalsIgnoreCase(d.getStatus()) && d.getWorkflowInstanceKey() == null)
                .map(d -> WorkflowIncidentItemResponse.builder()
                        .dossierId(d.getId())
                        .applicationId(d.getApplicationId())
                        .workflowInstanceKey(d.getWorkflowInstanceKey())
                        .incidentType("MISSING_ZEEBE_INSTANCE")
                        .message("Dossier is PENDING_APPROVAL without an active Zeebe process instance key")
                        .severity("WARNING")
                        .detectedAt(d.getSubmittedAt() != null ? d.getSubmittedAt() : d.getUpdatedAt())
                        .build())
                .toList();

        return WorkflowIncidentsResponse.builder()
                .source(SOURCE_DATABASE_FALLBACK)
                .camundaConnected(isCamundaConnected())
                .totalIncidents(incidents.size())
                .incidents(incidents)
                .build();
    }

    public WorkflowEventsResponse getWorkflowEvents(String dossierId, int limit) {
        int normalizedLimit = limit <= 0 ? 50 : Math.min(limit, MAX_EVENTS_LIMIT);
        List<AuditLog> logs = (dossierId != null && !dossierId.isBlank())
                ? auditLogRepository.findByDossierIdOrderByCreatedAtDesc(dossierId.trim())
                        .stream()
                        .limit(normalizedLimit)
                        .toList()
                : auditLogRepository.findAll(
                                PageRequest.of(0, normalizedLimit, Sort.by(Sort.Direction.DESC, "createdAt")))
                        .getContent();

        List<WorkflowEventItemResponse> events = logs.stream()
                .map(log -> WorkflowEventItemResponse.builder()
                        .id(log.getId())
                        .dossierId(log.getDossierId())
                        .action(log.getAction())
                        .oldValue(log.getOldValue())
                        .newValue(log.getNewValue())
                        .actorId(log.getActorId())
                        .actorRole(log.getActorRole())
                        .reason(log.getReason())
                        .timestamp(log.getCreatedAt())
                        .build())
                .toList();

        return WorkflowEventsResponse.builder()
                .source(SOURCE_DATABASE_FALLBACK)
                .camundaConnected(isCamundaConnected())
                .totalEvents(events.size())
                .events(events)
                .build();
    }

    private boolean isCamundaConnected() {
        return camundaClientProvider.getIfAvailable() != null;
    }

    private WorkflowInstanceItemResponse toInstanceItem(Dossier dossier) {
        return WorkflowInstanceItemResponse.builder()
                .dossierId(dossier.getId())
                .applicationId(dossier.getApplicationId())
                .applicantName(dossier.getApplicantName())
                .workflowInstanceKey(dossier.getWorkflowInstanceKey())
                .dossierStatus(dossier.getStatus())
                .currentTask(resolveCurrentTask(dossier.getStatus()))
                .makerId(dossier.getMakerId())
                .checkerId(dossier.getCheckerId())
                .submittedAt(dossier.getSubmittedAt())
                .reviewedAt(dossier.getReviewedAt())
                .updatedAt(dossier.getUpdatedAt())
                .build();
    }

    private String resolveCurrentTask(String status) {
        if (status == null) {
            return "UNKNOWN";
        }
        return switch (status.toUpperCase(Locale.ROOT)) {
            case "DRAFT" -> "MAKER_PREPARATION";
            case "PENDING_APPROVAL" -> "CHECKER_REVIEW";
            case "REJECTED" -> "MAKER_REWORK";
            case "APPROVED" -> "COMPLETED";
            default -> status.toUpperCase(Locale.ROOT);
        };
    }
}
