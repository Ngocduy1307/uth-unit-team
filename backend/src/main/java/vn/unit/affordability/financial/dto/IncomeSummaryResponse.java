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
public class IncomeSummaryResponse {

    private String dossierId;
    private BigDecimal eligibleMonthlyIncome;
    private int verifiedMonths;
    private int requiredMonths;
    private String dmnGateStatus;
    private String dmnGateMessage;
    private List<MonthlyIncomeBreakdownDto> monthlyBreakdown;
    private List<IncomeSourceDto> incomeSources;
}
