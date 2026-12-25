import StatsCard, { type TStatsCard } from"./StatsCard";


type TStatsCards = {
 card1: TStatsCard;
 card2: TStatsCard;
 card3: TStatsCard;
}

const StatsCards = ({ card1, card2, card3 }: TStatsCards) => {
 return (
   <div className="admin-stat-grid">
     {[card1,card2,card3].map(card => <StatsCard key={card.text} {...card} />)}
   </div>
 );
};

export default StatsCards;
