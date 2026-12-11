package vn.unit.affordability.statement.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.OffsetDateTime;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class StatementNormalizationResponse {

    private String runId;
    private String dossierId;
    private String sourceSystem;
    private int totalTransactions;
    private int duplicateCount;
    private int anomalyCount;
    private int monthsCovered;
    private boolean hasSixMonthContinuity;
    private String continuityNotes;
    private OffsetDateTime executedAt;
    private List<TransactionRecordResponse> transactions;
}
