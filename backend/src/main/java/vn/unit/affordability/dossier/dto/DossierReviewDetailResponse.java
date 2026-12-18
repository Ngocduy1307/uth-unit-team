package vn.unit.affordability.dossier.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import vn.unit.affordability.financial.dto.IncomeSummaryResponse;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;

import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class DossierReviewDetailResponse {

    private DossierResponse dossier;
    private IncomeSummaryResponse incomeSummary;
    private List<TransactionRecordResponse> transactions;
    private List<ReviewHistoryItemResponse> reviewHistory;
}
