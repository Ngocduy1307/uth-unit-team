package vn.unit.affordability.workflow.service;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.response.ProcessInstanceEvent;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.stereotype.Service;
import vn.unit.affordability.dossier.model.Dossier;

import java.util.HashMap;
import java.util.Map;

@Slf4j
@Service
@RequiredArgsConstructor
public class DossierWorkflowService {

    private static final String APPROVAL_PROCESS_ID = "affordability-approval-process";
    private static final String CHECKER_DECISION_MESSAGE = "checker-decision";

    private final ObjectProvider<CamundaClient> camundaClientProvider;

    public Long startApprovalProcess(Dossier dossier) {
        CamundaClient client = camundaClientProvider.getIfAvailable();
        if (client == null) {
            return null;
        }
        try {
            Map<String, Object> variables = new HashMap<>();
            variables.put("dossierId", dossier.getId());
            variables.put("applicationId", dossier.getApplicationId());
            variables.put("makerId", dossier.getMakerId());
            variables.put("status", dossier.getStatus());

            ProcessInstanceEvent event = client.newCreateInstanceCommand()
                    .bpmnProcessId(APPROVAL_PROCESS_ID)
                    .latestVersion()
                    .variables(variables)
                    .send()
                    .join();
            return event.getProcessInstanceKey();
        } catch (Exception ex) {
            log.warn("Camunda startApprovalProcess skipped for dossier {}: {}", dossier.getId(), ex.getMessage());
            return null;
        }
    }

    public void completeCheckerDecision(Dossier dossier, String decision, String comment) {
        CamundaClient client = camundaClientProvider.getIfAvailable();
        if (client == null) {
            return;
        }
        try {
            Map<String, Object> variables = new HashMap<>();
            variables.put("dossierId", dossier.getId());
            variables.put("decision", decision);
            variables.put("checkerId", dossier.getCheckerId());
            variables.put("reasonCode", "APPROVED".equalsIgnoreCase(decision) ? "CHECKER_APPROVED" : "CHECKER_REJECTED");

            client.newPublishMessageCommand()
                    .messageName(CHECKER_DECISION_MESSAGE)
                    .correlationKey(dossier.getId())
                    .variables(variables)
                    .send()
                    .join();
        } catch (Exception ex) {
            log.warn("Camunda completeCheckerDecision skipped for dossier {}: {}", dossier.getId(), ex.getMessage());
        }
    }
}
