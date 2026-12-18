package vn.unit.affordability.shared.audit.dto;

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
public class AuditLogResponse {

    private String id;
    private String dossierId;
    private String entityName;
    private String entityId;
    private String action;
    private String fieldName;
    private String oldValue;
    private String newValue;
    private String actorId;
    private String actorRole;
    private String reason;
    private OffsetDateTime createdAt;
}
