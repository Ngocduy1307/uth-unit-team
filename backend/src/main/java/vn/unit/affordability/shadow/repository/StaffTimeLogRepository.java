package vn.unit.affordability.shadow.repository;

import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.stereotype.Repository;
import vn.unit.affordability.shadow.model.StaffTimeLog;

import java.util.List;

@Repository
public interface StaffTimeLogRepository extends JpaRepository<StaffTimeLog, String> {

    List<StaffTimeLog> findByIsShadowOrderByCreatedAtDesc(Boolean isShadow);

    List<StaffTimeLog> findByIsShadowAndBankCodeOrderByCreatedAtDesc(Boolean isShadow, String bankCode);

    List<StaffTimeLog> findByDossierIdOrderByCreatedAtAsc(String dossierId);
}
