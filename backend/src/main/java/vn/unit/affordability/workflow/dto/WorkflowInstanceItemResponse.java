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
public class WorkflowInstanceItemResponse {

    private String dossierId;
    private String applicationId;
    private String applicantName;
    private Long workflowInstanceKey;
    private String dossierStatus;
    private String currentTask;
    private String makerId;
    private String checkerId;
    private OffsetDateTime submittedAt;
    private OffsetDateTime reviewedAt;
    private OffsetDateTime updatedAt;
}
