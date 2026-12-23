package vn.unit.affordability.workflow.service;

import io.camunda.client.CamundaClient;
import io.camunda.client.api.CamundaFuture;
import io.camunda.client.api.command.PublishMessageCommandStep1;
import io.camunda.client.api.response.PublishMessageResponse;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.api.extension.ExtendWith;
import org.mockito.ArgumentCaptor;
import org.mockito.Mock;
import org.mockito.junit.jupiter.MockitoExtension;
import org.springframework.beans.factory.ObjectProvider;
import vn.unit.affordability.dossier.model.Dossier;

import java.util.Map;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.mockito.ArgumentMatchers.anyMap;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

@ExtendWith(MockitoExtension.class)
class DossierWorkflowServiceTest {

    @Mock
    private ObjectProvider<CamundaClient> camundaClientProvider;

    @Mock
    private CamundaClient camundaClient;

    @Mock
    private PublishMessageCommandStep1 step1;

    @Mock
    private PublishMessageCommandStep1.PublishMessageCommandStep2 step2;

    @Mock
    private PublishMessageCommandStep1.PublishMessageCommandStep3 step3;

    @Mock
    private CamundaFuture<PublishMessageResponse> future;

    @Test
    @DisplayName("Does not include raw checkerComment in Camunda message variables")
    @SuppressWarnings("unchecked")
    void shouldOmitCheckerCommentFromCamundaVariables() {
        when(camundaClientProvider.getIfAvailable()).thenReturn(camundaClient);
        when(camundaClient.newPublishMessageCommand()).thenReturn(step1);
        when(step1.messageName(anyString())).thenReturn(step2);
        when(step2.correlationKey(anyString())).thenReturn(step3);
        when(step3.variables(anyMap())).thenReturn(step3);
        when(step3.send()).thenReturn(future);
        when(future.join()).thenReturn(null);

        DossierWorkflowService service = new DossierWorkflowService(camundaClientProvider);
        Dossier dossier = Dossier.builder().id("dos-1").checkerId("checker01").build();

        service.completeCheckerDecision(dossier, "REJECTED", "Khach hang Nguyen Van A no 50tr");

        ArgumentCaptor<Map<String, Object>> captor = ArgumentCaptor.forClass(Map.class);
        verify(step3).variables(captor.capture());
        Map<String, Object> vars = captor.getValue();
        assertFalse(vars.containsKey("checkerComment"));
        assertEquals("CHECKER_REJECTED", vars.get("reasonCode"));
    }
}
