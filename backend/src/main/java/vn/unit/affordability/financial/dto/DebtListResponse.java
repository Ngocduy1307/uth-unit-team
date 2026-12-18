package vn.unit.affordability.financial.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.math.BigDecimal;
import java.util.List;

@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
@JsonInclude(JsonInclude.Include.NON_NULL)
public class DebtListResponse {

    private String dossierId;
    private Long dossierVersion;
    private int totalCount;
    private BigDecimal totalMonthlyDebtPayments;
    private BigDecimal totalOutstandingBalance;
    private List<DebtRecordResponse> debts;
}
