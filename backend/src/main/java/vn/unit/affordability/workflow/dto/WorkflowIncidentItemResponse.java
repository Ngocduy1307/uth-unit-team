package vn.unit.affordability.workflow.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.OffsetDateTime;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class WorkflowIncidentItemResponse {

    private String dossierId;
    private String applicationId;
    private Long workflowInstanceKey;
    private String incidentType;
    private String message;
    private String severity;
    private OffsetDateTime detectedAt;
}
