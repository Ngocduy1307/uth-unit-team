package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import vn.unit.affordability.statement.dto.TransactionRecordResponse;

import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class CandidateMatchingResponse {

    private String dossierId;
    private List<MatchedIncomePairResponse> matched;
    private List<PayrollRecordResponse> unmatchedPayroll;
    private List<TransactionRecordResponse> unmatchedBankCredits;
    private boolean matchingReady;
}
